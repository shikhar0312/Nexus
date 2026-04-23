import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI, Content, Tool, Part } from '@google/generative-ai';
import { LLMProviderInterface, LLMCompletionOptions } from '../llm-provider.interface';
import { LLMMessage, LLMResponse, LLMProvider, LLMToolCall } from '../../common/types';
import { AgentException } from '../../common/exceptions';
import { measureTime, estimateTokenCount } from '../../common/utils';
import { zodToJsonSchema } from '../../validation/zod-to-json-schema';

@Injectable()
export class GoogleProvider implements LLMProviderInterface {
    private readonly logger = new Logger(GoogleProvider.name);
    private client: GoogleGenerativeAI | null = null;
    readonly name = LLMProvider.GOOGLE;
    readonly models = ['gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-2.0-flash-exp'];

    constructor(private configService: ConfigService) {
        const apiKey = this.configService.get<string>('GOOGLE_API_KEY');
        if (apiKey && apiKey !== 'xxx') {
            this.client = new GoogleGenerativeAI(apiKey);
            this.logger.log('Google Gemini provider initialized');
        }
    }

    isAvailable(): boolean {
        return this.client !== null;
    }

    async complete(
        messages: LLMMessage[],
        options: LLMCompletionOptions,
    ): Promise<LLMResponse> {
        if (!this.client) {
            throw new AgentException(
                'LLM_ERROR' as any,
                'Google client not initialized - missing API key',
            );
        }

        try {
            const modelName = options.model || this.models[0];
            const { result: response, durationMs } = await measureTime(async () => {
                const model = this.client!.getGenerativeModel({
                    model: modelName,
                    generationConfig: {
                        temperature: options.temperature ?? 0.7,
                        maxOutputTokens: options.maxTokens ?? 4096,
                        stopSequences: options.stopSequences,
                    },
                });

                const { systemInstruction, history, currentMessage } = this.formatMessages(messages);
                const tools = options.tools ? this.formatTools(options.tools) : undefined;

                const chat = model.startChat({
                    history,
                    systemInstruction,
                    tools,
                });

                return chat.sendMessage(currentMessage);
            });

            const content = response.response.text();
            const toolCalls = this.parseToolCalls(response.response);

            // Estimate tokens since Gemini doesn't always return usage
            const totalText = messages.map(m => m.content).join('') + content;
            const estimatedTokens = estimateTokenCount(totalText);

            return {
                content,
                toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
                usage: {
                    promptTokens: Math.floor(estimatedTokens * 0.6),
                    completionTokens: Math.floor(estimatedTokens * 0.4),
                    totalTokens: estimatedTokens,
                },
                provider: LLMProvider.GOOGLE,
                model: modelName,
                latencyMs: durationMs,
            };
        } catch (error: any) {
            this.logger.error(`Google completion failed: ${error.message}`);

            if (error.message?.includes('quota')) {
                throw AgentException.llmRateLimit('google');
            }

            throw AgentException.fromError(error, 'LLM_ERROR' as any);
        }
    }

    private formatMessages(messages: LLMMessage[]): {
        systemInstruction: string;
        history: Content[];
        currentMessage: string | Part[];
    } {
        let systemInstruction = '';
        const history: Content[] = [];
        let currentMessage: string | Part[] = '';

        for (let i = 0; i < messages.length; i++) {
            const msg = messages[i];

            if (msg.role === 'system') {
                systemInstruction += msg.content + '\n';
            } else if (i === messages.length - 1) {
                // Last message is the current input
                if (msg.role === 'tool') {
                    currentMessage = [{
                        functionResponse: {
                            name: msg.name || 'tool_response',
                            response: { result: msg.content },
                        }
                    }];
                } else {
                    currentMessage = msg.content;
                }
            } else {
                // Previous messages go to history
                if (msg.role === 'tool') {
                    history.push({
                        role: 'function',
                        parts: [{
                            functionResponse: {
                                name: msg.name || 'tool_response',
                                response: { result: msg.content },
                            }
                        }],
                    });
                } else {
                    history.push({
                        role: msg.role === 'assistant' ? 'model' : 'user',
                        parts: [{ text: msg.content }],
                    });
                }
            }
        }

        return { systemInstruction: systemInstruction.trim(), history, currentMessage };
    }

    private formatTools(tools: any[]): Tool[] {
        return [{
            functionDeclarations: tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                parameters: zodToJsonSchema(tool.inputSchema) as any,
            })),
        }] as Tool[];
    }

    private parseToolCalls(response: any): LLMToolCall[] {
        const calls: LLMToolCall[] = [];

        try {
            const candidates = response.candidates || [];
            for (const candidate of candidates) {
                const parts = candidate.content?.parts || [];
                for (const part of parts) {
                    if (part.functionCall) {
                        calls.push({
                            id: `fc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                            name: part.functionCall.name,
                            arguments: part.functionCall.args || {},
                        });
                    }
                }
            }
        } catch {
            // No tool calls
        }

        return calls;
    }
}

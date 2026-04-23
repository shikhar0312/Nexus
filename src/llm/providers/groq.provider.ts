import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Groq from 'groq-sdk';
import { LLMProviderInterface, LLMCompletionOptions } from '../llm-provider.interface';
import { LLMMessage, LLMResponse, LLMProvider, LLMToolCall } from '../../common/types';
import { AgentException } from '../../common/exceptions';
import { measureTime } from '../../common/utils';
import { zodToJsonSchema } from '../../validation/zod-to-json-schema';

@Injectable()
export class GroqProvider implements LLMProviderInterface {
    private readonly logger = new Logger(GroqProvider.name);
    private client: Groq | null = null;
    readonly name = LLMProvider.GROQ;
    // Optimized for free tier usage and tool calling
    readonly models = [
        'llama-3.1-8b-instant',                    // Fast, low tokens
        'meta-llama/llama-4-scout-17b-16e-inst',   // Llama 4
        'qwen/qwen3-32b',                          // Strong alternative
        'groq/compound-mini',                       // Built-in tool use
    ];

    constructor(private configService: ConfigService) {
        const apiKey = this.configService.get<string>('GROQ_API_KEY');
        if (apiKey && apiKey !== 'gsk_xxx') {
            this.client = new Groq({ apiKey });
            this.logger.log('Groq provider initialized');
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
                'Groq client not initialized - missing API key',
            );
        }

        try {
            const model = options.model || this.models[0];
            const { result: response, durationMs } = await measureTime(async () => {
                const groqMessages = this.formatMessages(messages);
                const tools = options.tools ? this.formatTools(options.tools) : undefined;

                return this.client!.chat.completions.create({
                    model,
                    messages: groqMessages,
                    temperature: options.temperature ?? 0.7,
                    max_tokens: options.maxTokens ?? 4096,
                    tools,
                    tool_choice: options.tools ? (options.toolChoice ?? 'auto') : undefined,
                    stop: options.stopSequences,
                });
            });

            const choice = response.choices[0];
            const toolCalls = this.parseToolCalls(choice.message.tool_calls);

            return {
                content: choice.message.content || '',
                toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
                usage: {
                    promptTokens: response.usage?.prompt_tokens || 0,
                    completionTokens: response.usage?.completion_tokens || 0,
                    totalTokens: response.usage?.total_tokens || 0,
                },
                provider: LLMProvider.GROQ,
                model,
                latencyMs: durationMs,
            };
        } catch (error: any) {
            this.logger.error(`Groq completion failed: ${error.message}`);

            if (error.status === 429) {
                throw AgentException.llmRateLimit('groq');
            }
            if (error.code === 'context_length_exceeded') {
                throw AgentException.llmContextOverflow(0, 0);
            }

            throw AgentException.fromError(error, 'LLM_ERROR' as any);
        }
    }

    private formatMessages(messages: LLMMessage[]): Groq.Chat.ChatCompletionMessageParam[] {
        return messages.map((msg) => {
            if (msg.role === 'tool') {
                return {
                    role: 'tool' as const,
                    content: msg.content,
                    tool_call_id: msg.toolCallId!,
                };
            }
            return {
                role: msg.role as 'system' | 'user' | 'assistant',
                content: msg.content,
            };
        });
    }

    private formatTools(tools: any[]): Groq.Chat.ChatCompletionTool[] {
        return tools.map((tool) => ({
            type: 'function' as const,
            function: {
                name: tool.name,
                description: tool.description,
                parameters: zodToJsonSchema(tool.inputSchema),
            },
        }));
    }

    private parseToolCalls(
        toolCalls?: Groq.Chat.ChatCompletionMessageToolCall[],
    ): LLMToolCall[] {
        if (!toolCalls) return [];

        return toolCalls.map((tc) => ({
            id: tc.id,
            name: tc.function.name,
            arguments: JSON.parse(tc.function.arguments || '{}'),
        }));
    }
}

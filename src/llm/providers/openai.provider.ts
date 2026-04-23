import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { LLMProviderInterface, LLMCompletionOptions } from '../llm-provider.interface';
import { LLMMessage, LLMResponse, LLMProvider, LLMToolCall } from '../../common/types';
import { AgentException } from '../../common/exceptions';
import { measureTime } from '../../common/utils';
import { zodToJsonSchema } from '../../validation/zod-to-json-schema';

@Injectable()
export class OpenAIProvider implements LLMProviderInterface {
    private readonly logger = new Logger(OpenAIProvider.name);
    private client: OpenAI | null = null;
    readonly name = LLMProvider.OPENAI;
    readonly models = ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'];

    constructor(private configService: ConfigService) {
        const apiKey = this.configService.get<string>('OPENAI_API_KEY');
        if (apiKey && apiKey !== 'sk-xxx') {
            this.client = new OpenAI({ apiKey });
            this.logger.log('OpenAI provider initialized');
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
                'OpenAI client not initialized - missing API key',
            );
        }

        try {
            const model = options.model || this.models[0];
            const { result: response, durationMs } = await measureTime(async () => {
                const openaiMessages = this.formatMessages(messages);
                const tools = options.tools ? this.formatTools(options.tools) : undefined;

                return this.client!.chat.completions.create({
                    model,
                    messages: openaiMessages,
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
                provider: LLMProvider.OPENAI,
                model,
                latencyMs: durationMs,
            };
        } catch (error: any) {
            this.logger.error(`OpenAI completion failed: ${error.message}`);

            if (error.status === 429) {
                throw AgentException.llmRateLimit('openai');
            }
            if (error.code === 'context_length_exceeded') {
                throw AgentException.llmContextOverflow(0, 0); // Token counts from error
            }

            throw AgentException.fromError(error, 'LLM_ERROR' as any);
        }
    }

    private formatMessages(messages: LLMMessage[]): OpenAI.Chat.ChatCompletionMessageParam[] {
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

    private formatTools(tools: any[]): OpenAI.Chat.ChatCompletionTool[] {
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
        toolCalls?: OpenAI.Chat.ChatCompletionMessageToolCall[],
    ): LLMToolCall[] {
        if (!toolCalls) return [];

        return toolCalls.map((tc) => ({
            id: tc.id,
            name: tc.function.name,
            arguments: JSON.parse(tc.function.arguments || '{}'),
        }));
    }
}

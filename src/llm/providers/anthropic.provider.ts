import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import { LLMProviderInterface, LLMCompletionOptions } from '../llm-provider.interface';
import { LLMMessage, LLMResponse, LLMProvider, LLMToolCall } from '../../common/types';
import { AgentException } from '../../common/exceptions';
import { measureTime } from '../../common/utils';
import { zodToJsonSchema } from '../../validation/zod-to-json-schema';

@Injectable()
export class AnthropicProvider implements LLMProviderInterface {
    private readonly logger = new Logger(AnthropicProvider.name);
    private client: Anthropic | null = null;
    readonly name = LLMProvider.ANTHROPIC;
    readonly models = ['claude-3-5-sonnet-20241022', 'claude-3-opus-20240229', 'claude-3-haiku-20240307'];

    constructor(private configService: ConfigService) {
        const apiKey = this.configService.get<string>('ANTHROPIC_API_KEY');
        if (apiKey && apiKey !== 'sk-ant-xxx') {
            this.client = new Anthropic({ apiKey });
            this.logger.log('Anthropic provider initialized');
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
                'Anthropic client not initialized - missing API key',
            );
        }

        try {
            const model = options.model || this.models[0];
            const { systemMessage, userMessages } = this.formatMessages(messages);
            const tools = options.tools ? this.formatTools(options.tools) : undefined;

            const { result: response, durationMs } = await measureTime(async () => {
                return this.client!.messages.create({
                    model: model as 'claude-3-5-sonnet-20241022' | 'claude-3-opus-20240229' | 'claude-3-haiku-20240307',
                    max_tokens: options.maxTokens ?? 4096,
                    system: systemMessage,
                    messages: userMessages,
                    tools,
                    tool_choice: options.tools
                        ? { type: options.toolChoice === 'required' ? 'any' : 'auto' }
                        : undefined,
                    stop_sequences: options.stopSequences,
                });
            });

            const content = this.extractContent(response.content);
            const toolCalls = this.parseToolCalls(response.content);

            return {
                content,
                toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
                usage: {
                    promptTokens: response.usage.input_tokens,
                    completionTokens: response.usage.output_tokens,
                    totalTokens: response.usage.input_tokens + response.usage.output_tokens,
                },
                provider: LLMProvider.ANTHROPIC,
                model,
                latencyMs: durationMs,
            };
        } catch (error: any) {
            this.logger.error(`Anthropic completion failed: ${error.message}`);

            if (error.status === 429) {
                throw AgentException.llmRateLimit('anthropic');
            }

            throw AgentException.fromError(error, 'LLM_ERROR' as any);
        }
    }

    private formatMessages(messages: LLMMessage[]): {
        systemMessage: string;
        userMessages: Anthropic.MessageParam[];
    } {
        let systemMessage = '';
        const userMessages: Anthropic.MessageParam[] = [];

        for (const msg of messages) {
            if (msg.role === 'system') {
                systemMessage += msg.content + '\n';
            } else if (msg.role === 'tool') {
                userMessages.push({
                    role: 'user',
                    content: [{
                        type: 'tool_result',
                        tool_use_id: msg.toolCallId!,
                        content: msg.content,
                    }],
                });
            } else {
                userMessages.push({
                    role: msg.role === 'assistant' ? 'assistant' : 'user',
                    content: msg.content,
                });
            }
        }

        return { systemMessage: systemMessage.trim(), userMessages };
    }

    private formatTools(tools: any[]): Anthropic.Tool[] {
        return tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: zodToJsonSchema(tool.inputSchema) as Anthropic.Tool.InputSchema,
        }));
    }

    private extractContent(content: Anthropic.ContentBlock[]): string {
        return content
            .filter((block): block is Anthropic.TextBlock => block.type === 'text')
            .map((block) => block.text)
            .join('');
    }

    private parseToolCalls(content: Anthropic.ContentBlock[]): LLMToolCall[] {
        return content
            .filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
            .map((block) => ({
                id: block.id,
                name: block.name,
                arguments: block.input as Record<string, unknown>,
            }));
    }
}

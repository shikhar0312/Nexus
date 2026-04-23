import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LLMProviderInterface, LLMCompletionOptions } from './llm-provider.interface';
import { LlmRouterService, RerouteEvent } from './llm-router.service';
import { LLMMessage, LLMResponse, LLMProvider, ToolDefinition } from '../common/types';
import { AgentException } from '../common/exceptions';

// Extended response with routing info
export interface LLMResponseWithRouting extends LLMResponse {
    routingInfo?: {
        keyId: string;
        reroutes: RerouteEvent[];
    };
}

@Injectable()
export class LlmGatewayService {
    private readonly logger = new Logger(LlmGatewayService.name);

    constructor(
        private configService: ConfigService,
        private llmRouter: LlmRouterService,
    ) {
        this.logInitialization();
    }

    private logInitialization() {
        if (this.llmRouter.isAvailable()) {
            this.logger.log(
                `LLM Gateway initialized with Groq Router (${this.llmRouter.getAvailableKeyCount()} keys)`
            );
        } else {
            this.logger.warn('LLM Gateway: No providers available!');
        }
    }

    getAvailableProviders(): LLMProvider[] {
        if (this.llmRouter.isAvailable()) {
            return [LLMProvider.GROQ];
        }
        return [];
    }

    getDefaultModel(): string {
        return this.llmRouter.models[0];
    }

    getProviderStatus() {
        return this.llmRouter.getProviderStatus();
    }

    getRecentReroutes(limit = 10) {
        return this.llmRouter.getRecentReroutes(limit);
    }

    async complete(
        messages: LLMMessage[],
        options: {
            provider?: LLMProvider;
            model?: string;
            temperature?: number;
            maxTokens?: number;
            tools?: ToolDefinition[];
            toolChoice?: 'auto' | 'none' | 'required';
        } = {},
    ): Promise<LLMResponseWithRouting> {
        if (!this.llmRouter.isAvailable()) {
            throw new AgentException(
                'LLM_ERROR' as any,
                'No LLM providers available',
            );
        }

        try {
            const completionOptions: LLMCompletionOptions = {
                model: options.model,
                temperature: options.temperature,
                maxTokens: options.maxTokens,
                tools: options.tools,
                toolChoice: options.toolChoice,
            };

            const response = await this.llmRouter.complete(messages, completionOptions);

            this.logger.debug(
                `Completion successful via ${response.routingInfo.keyId}: ` +
                `${response.usage.totalTokens} tokens, ${response.latencyMs}ms` +
                (response.routingInfo.reroutes.length > 0
                    ? `, ${response.routingInfo.reroutes.length} reroutes`
                    : '')
            );

            return response;
        } catch (error: any) {
            this.logger.error(`LLM completion failed: ${error.message}`);
            throw error;
        }
    }

    async completeWithTools(
        messages: LLMMessage[],
        tools: ToolDefinition[],
        options: {
            provider?: LLMProvider;
            model?: string;
            temperature?: number;
            maxTokens?: number;
        } = {},
    ): Promise<LLMResponseWithRouting> {
        return this.complete(messages, {
            ...options,
            tools,
            toolChoice: 'auto',
        });
    }
}

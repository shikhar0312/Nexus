import { LLMMessage, LLMResponse, ToolDefinition } from '../common/types';

export interface LLMProviderInterface {
    readonly name: string;
    readonly models: string[];

    complete(
        messages: LLMMessage[],
        options: LLMCompletionOptions,
    ): Promise<LLMResponse>;

    isAvailable(): boolean;
}

export interface LLMCompletionOptions {
    model?: string;
    temperature?: number;
    maxTokens?: number;
    tools?: ToolDefinition[];
    toolChoice?: 'auto' | 'none' | 'required';
    stopSequences?: string[];
}

export interface ProviderConfig {
    apiKey: string;
    baseUrl?: string;
    timeout?: number;
}

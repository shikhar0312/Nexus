import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Groq from 'groq-sdk';
import { LLMMessage, LLMResponse, LLMProvider, LLMToolCall, ToolDefinition } from '../common/types';
import { AgentException } from '../common/exceptions';
import { LLMCompletionOptions } from './llm-provider.interface';

// ========================
// Provider Key State
// ========================

export enum ProviderKeyStatus {
    AVAILABLE = 'AVAILABLE',
    COOLDOWN = 'COOLDOWN',
    DEGRADED = 'DEGRADED',
    DISABLED = 'DISABLED',
}

export interface ProviderKeyState {
    id: string;
    apiKey: string;
    status: ProviderKeyStatus;
    weight: number;
    cooldownUntil: number;
    lastUsed: number;
    errorCount: number;
    successCount: number;
    totalRequests: number;
    recentLatencies: number[];  // Rolling window of last N latencies
    errorHistory: Array<{ timestamp: number; error: string; retryAfter?: number }>;
}

export interface RoutingDecision {
    selectedKey: ProviderKeyState;
    reason: string;
    alternativesConsidered: number;
    skippedKeys: Array<{ id: string; reason: string }>;
}

export interface RerouteEvent {
    fromKey: string;
    toKey: string;
    error: string;
    action: string;
    timestamp: number;
}

// ========================
// LLM Router Service
// ========================

@Injectable()
export class LlmRouterService implements OnModuleInit {
    private readonly logger = new Logger(LlmRouterService.name);
    private providerKeys: Map<string, ProviderKeyState> = new Map();
    private clients: Map<string, Groq> = new Map();
    private rerouteHistory: RerouteEvent[] = [];

    // Configuration
    private readonly MAX_LATENCY_SAMPLES = 10;
    private readonly ERROR_THRESHOLD = 5;  // Errors before degraded status
    private readonly DEFAULT_COOLDOWN_MS = 60000;  // 1 minute default cooldown
    private readonly LATENCY_THRESHOLD_MS = 15000;  // 15 seconds (free tier APIs can be slow)
    private readonly ERROR_WINDOW_MS = 300000;  // 5 minutes error window

    // Supported models - optimized for free tier usage and tool calling
    // Priority: fast + low token usage first
    readonly models = [
        'llama-3.1-8b-instant',                    // Fast, low tokens, great for tools
        'meta-llama/llama-4-scout-17b-16e-inst',   // Llama 4, better reasoning
        'qwen/qwen3-32b',                          // Strong alternative
        'groq/compound-mini',                       // Built-in tool use
    ];

    constructor(private configService: ConfigService) { }

    onModuleInit() {
        this.initializeProviderKeys();
    }

    private initializeProviderKeys() {
        // Load multiple Groq API keys from environment
        // Format: GROQ_API_KEY, GROQ_API_KEY_2, GROQ_API_KEY_3, etc.
        const keys: Array<{ key: string; weight: number }> = [];

        // Primary key
        const primaryKey = this.configService.get<string>('GROQ_API_KEY');
        if (primaryKey) {
            keys.push({ key: primaryKey, weight: 0.4 });
        }

        // Secondary keys (GROQ_API_KEY_2, GROQ_API_KEY_3, etc.)
        for (let i = 2; i <= 10; i++) {
            const key = this.configService.get<string>(`GROQ_API_KEY_${i}`);
            if (key) {
                // Distribute remaining weight among secondary keys
                keys.push({ key, weight: 0.3 });
            }
        }

        if (keys.length === 0) {
            this.logger.warn('No Groq API keys configured. LLM Router will not function.');
            return;
        }

        // Normalize weights
        const totalWeight = keys.reduce((sum, k) => sum + k.weight, 0);

        keys.forEach((keyConfig, index) => {
            const id = `groq_key_${index + 1}`;
            const state: ProviderKeyState = {
                id,
                apiKey: keyConfig.key,
                status: ProviderKeyStatus.AVAILABLE,
                weight: keyConfig.weight / totalWeight,
                cooldownUntil: 0,
                lastUsed: 0,
                errorCount: 0,
                successCount: 0,
                totalRequests: 0,
                recentLatencies: [],
                errorHistory: [],
            };

            this.providerKeys.set(id, state);
            this.clients.set(id, new Groq({ apiKey: keyConfig.key }));

            this.logger.log(`Registered provider key: ${id} (weight: ${(state.weight * 100).toFixed(1)}%)`);
        });

        this.logger.log(`LLM Router initialized with ${this.providerKeys.size} Groq API keys`);
    }

    // ========================
    // Routing Logic
    // ========================

    private selectBestProvider(): RoutingDecision {
        const now = Date.now();
        const skippedKeys: Array<{ id: string; reason: string }> = [];
        const candidates: Array<{ key: ProviderKeyState; score: number }> = [];

        for (const [id, state] of this.providerKeys) {
            // Check if in cooldown
            if (state.status === ProviderKeyStatus.COOLDOWN) {
                if (now < state.cooldownUntil) {
                    skippedKeys.push({ id, reason: `In cooldown until ${new Date(state.cooldownUntil).toISOString()}` });
                    continue;
                }
                // Cooldown expired, reset to available
                state.status = ProviderKeyStatus.AVAILABLE;
                state.errorCount = 0;
            }

            // Check if disabled
            if (state.status === ProviderKeyStatus.DISABLED) {
                skippedKeys.push({ id, reason: 'Provider disabled' });
                continue;
            }

            // Check recent error rate
            const recentErrors = state.errorHistory.filter(e => now - e.timestamp < this.ERROR_WINDOW_MS).length;
            if (recentErrors >= this.ERROR_THRESHOLD) {
                state.status = ProviderKeyStatus.DEGRADED;
            }

            // Check average latency (require at least 5 samples before skipping)
            const avgLatency = this.getAverageLatency(state);
            if (avgLatency > this.LATENCY_THRESHOLD_MS && state.recentLatencies.length >= 5) {
                skippedKeys.push({ id, reason: `High latency: ${avgLatency.toFixed(0)}ms` });
                continue;
            }

            // Calculate score (higher is better)
            let score = state.weight * 100;

            // Penalize degraded status
            if (state.status === ProviderKeyStatus.DEGRADED) {
                score *= 0.5;
            }

            // Penalize recent errors
            score -= recentErrors * 10;

            // Penalize high latency
            if (avgLatency > 0) {
                score -= (avgLatency / 1000) * 5;
            }

            // Bonus for less recent usage (load balancing)
            const timeSinceLastUse = now - state.lastUsed;
            score += Math.min(timeSinceLastUse / 10000, 10);

            candidates.push({ key: state, score });
        }

        if (candidates.length === 0) {
            throw AgentException.llmError('All Groq API keys are unavailable or in cooldown');
        }

        // Sort by score (descending) and select best
        candidates.sort((a, b) => b.score - a.score);
        const selected = candidates[0].key;

        return {
            selectedKey: selected,
            reason: `Score: ${candidates[0].score.toFixed(1)}, Status: ${selected.status}`,
            alternativesConsidered: candidates.length - 1,
            skippedKeys,
        };
    }

    private getAverageLatency(state: ProviderKeyState): number {
        if (state.recentLatencies.length === 0) return 0;
        return state.recentLatencies.reduce((a, b) => a + b, 0) / state.recentLatencies.length;
    }

    // ========================
    // Rate Limit Handling
    // ========================

    private handleRateLimitError(
        keyState: ProviderKeyState,
        error: any,
    ): { cooldownMs: number; retryAfter?: number } {
        const now = Date.now();
        let retryAfter: number | undefined;
        let cooldownMs = this.DEFAULT_COOLDOWN_MS;

        // Try to extract retry-after from error
        if (error.headers?.['retry-after']) {
            retryAfter = parseInt(error.headers['retry-after'], 10) * 1000;
            cooldownMs = retryAfter;
        } else if (error.message?.includes('retry')) {
            // Try to parse from error message
            const match = error.message.match(/(\d+)\s*seconds?/i);
            if (match) {
                retryAfter = parseInt(match[1], 10) * 1000;
                cooldownMs = retryAfter;
            }
        }

        // Update key state
        keyState.status = ProviderKeyStatus.COOLDOWN;
        keyState.cooldownUntil = now + cooldownMs;
        keyState.errorCount++;
        keyState.errorHistory.push({
            timestamp: now,
            error: 'RATE_LIMIT',
            retryAfter,
        });

        this.logger.warn(
            `Rate limit hit on ${keyState.id}. ` +
            `Cooldown until: ${new Date(keyState.cooldownUntil).toISOString()}. ` +
            `Retry-after: ${retryAfter ? `${retryAfter / 1000}s` : 'unknown'}`
        );

        return { cooldownMs, retryAfter };
    }

    private recordSuccess(keyState: ProviderKeyState, latencyMs: number) {
        keyState.successCount++;
        keyState.totalRequests++;
        keyState.lastUsed = Date.now();

        // Update latency window
        keyState.recentLatencies.push(latencyMs);
        if (keyState.recentLatencies.length > this.MAX_LATENCY_SAMPLES) {
            keyState.recentLatencies.shift();
        }

        // If was degraded and now successful, upgrade to available
        if (keyState.status === ProviderKeyStatus.DEGRADED && keyState.successCount > keyState.errorCount) {
            keyState.status = ProviderKeyStatus.AVAILABLE;
            this.logger.log(`Provider ${keyState.id} recovered from degraded status`);
        }
    }

    private recordError(keyState: ProviderKeyState, error: string) {
        keyState.errorCount++;
        keyState.totalRequests++;
        keyState.errorHistory.push({
            timestamp: Date.now(),
            error,
        });

        // Keep error history bounded
        if (keyState.errorHistory.length > 50) {
            keyState.errorHistory = keyState.errorHistory.slice(-50);
        }
    }

    // ========================
    // Main Completion Method
    // ========================

    async complete(
        messages: LLMMessage[],
        options: LLMCompletionOptions = {},
    ): Promise<LLMResponse & { routingInfo: { keyId: string; reroutes: RerouteEvent[] } }> {
        const maxAttempts = this.providerKeys.size;
        const attemptedKeys: Set<string> = new Set();
        const reroutes: RerouteEvent[] = [];

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            // Select best available key
            let decision: RoutingDecision;
            try {
                decision = this.selectBestProvider();
            } catch (error: any) {
                throw error;
            }

            const keyState = decision.selectedKey;

            // Skip if already attempted this key
            if (attemptedKeys.has(keyState.id)) {
                continue;
            }
            attemptedKeys.add(keyState.id);

            const client = this.clients.get(keyState.id);
            if (!client) {
                continue;
            }

            this.logger.debug(
                `Routing to ${keyState.id} (attempt ${attempt + 1}/${maxAttempts}). ` +
                `Reason: ${decision.reason}. Alternatives: ${decision.alternativesConsidered}`
            );

            const startTime = Date.now();

            try {
                const groqMessages = this.formatMessages(messages);
                const model = options.model || this.models[0];

                const requestParams: any = {
                    model,
                    messages: groqMessages,
                    temperature: options.temperature ?? 0.7,
                    max_tokens: options.maxTokens ?? 4096,
                };

                if (options.tools && options.tools.length > 0) {
                    requestParams.tools = this.formatTools(options.tools);
                    requestParams.tool_choice = options.toolChoice || 'auto';
                }

                const completion = await client.chat.completions.create(requestParams);
                const latencyMs = Date.now() - startTime;

                // Record success
                this.recordSuccess(keyState, latencyMs);

                const response = completion.choices[0]?.message;
                const toolCalls = this.parseToolCalls(response?.tool_calls);

                return {
                    content: response?.content || '',
                    toolCalls,
                    usage: {
                        promptTokens: completion.usage?.prompt_tokens || 0,
                        completionTokens: completion.usage?.completion_tokens || 0,
                        totalTokens: completion.usage?.total_tokens || 0,
                    },
                    provider: LLMProvider.GROQ,
                    model,
                    latencyMs,
                    routingInfo: {
                        keyId: keyState.id,
                        reroutes,
                    },
                };
            } catch (error: any) {
                const latencyMs = Date.now() - startTime;

                // Check if rate limit error
                if (error.status === 429 || error.message?.includes('rate limit')) {
                    const { cooldownMs, retryAfter } = this.handleRateLimitError(keyState, error);

                    // Record reroute event
                    if (attempt < maxAttempts - 1) {
                        try {
                            const nextDecision = this.selectBestProvider();
                            const rerouteEvent: RerouteEvent = {
                                fromKey: keyState.id,
                                toKey: nextDecision.selectedKey.id,
                                error: 'RATE_LIMIT',
                                action: 'provider_cooldown',
                                timestamp: Date.now(),
                            };
                            reroutes.push(rerouteEvent);
                            this.rerouteHistory.push(rerouteEvent);

                            this.logger.log(
                                `Rerouting from ${keyState.id} to ${nextDecision.selectedKey.id} due to rate limit`
                            );
                        } catch {
                            // No more providers available
                        }
                    }

                    continue;  // Try next provider
                }

                // Other errors
                this.recordError(keyState, error.message || 'UNKNOWN_ERROR');
                this.logger.error(`Groq completion failed on ${keyState.id}: ${error.message}`);

                // For non-rate-limit errors, still try to reroute
                if (attempt < maxAttempts - 1) {
                    const rerouteEvent: RerouteEvent = {
                        fromKey: keyState.id,
                        toKey: 'pending',
                        error: error.message || 'UNKNOWN_ERROR',
                        action: 'failover',
                        timestamp: Date.now(),
                    };
                    reroutes.push(rerouteEvent);
                    continue;
                }

                throw AgentException.llmError(error.message || 'Groq completion failed');
            }
        }

        throw AgentException.llmError('All Groq API keys exhausted or rate limited');
    }

    // ========================
    // Message/Tool Formatting
    // ========================

    private formatMessages(messages: LLMMessage[]): Groq.Chat.ChatCompletionMessageParam[] {
        return messages.map((msg) => {
            if (msg.role === 'tool') {
                return {
                    role: 'tool' as const,
                    content: msg.content,
                    tool_call_id: msg.toolCallId || '',
                };
            }
            return {
                role: msg.role as 'system' | 'user' | 'assistant',
                content: msg.content,
            };
        });
    }

    private formatTools(tools: ToolDefinition[]): Groq.Chat.ChatCompletionTool[] {
        return tools.map((tool) => ({
            type: 'function' as const,
            function: {
                name: tool.name,
                description: tool.description,
                parameters: tool.inputSchema._def ? this.zodToJsonSchema(tool.inputSchema) : tool.inputSchema,
            },
        }));
    }

    private zodToJsonSchema(schema: any): any {
        // Simple Zod to JSON Schema conversion
        if (schema._def?.typeName === 'ZodObject') {
            const properties: Record<string, any> = {};
            const required: string[] = [];

            for (const [key, value] of Object.entries(schema.shape || {})) {
                properties[key] = this.zodToJsonSchema(value);
                if (!(value as any).isOptional?.()) {
                    required.push(key);
                }
            }

            return { type: 'object', properties, required };
        }

        if (schema._def?.typeName === 'ZodString') return { type: 'string' };
        if (schema._def?.typeName === 'ZodNumber') return { type: 'number' };
        if (schema._def?.typeName === 'ZodBoolean') return { type: 'boolean' };
        if (schema._def?.typeName === 'ZodArray') {
            return { type: 'array', items: this.zodToJsonSchema(schema._def.type) };
        }

        return { type: 'string' };
    }

    private parseToolCalls(toolCalls?: Groq.Chat.ChatCompletionMessageToolCall[]): LLMToolCall[] | undefined {
        if (!toolCalls || toolCalls.length === 0) return undefined;

        return toolCalls.map((tc) => ({
            id: tc.id,
            name: tc.function.name,
            arguments: JSON.parse(tc.function.arguments || '{}'),
        }));
    }

    // ========================
    // Status & Metrics
    // ========================

    isAvailable(): boolean {
        return this.providerKeys.size > 0;
    }

    getProviderStatus(): Record<string, any> {
        const status: Record<string, any> = {};

        for (const [id, state] of this.providerKeys) {
            status[id] = {
                status: state.status,
                weight: (state.weight * 100).toFixed(1) + '%',
                successRate: state.totalRequests > 0
                    ? ((state.successCount / state.totalRequests) * 100).toFixed(1) + '%'
                    : 'N/A',
                avgLatencyMs: this.getAverageLatency(state).toFixed(0),
                totalRequests: state.totalRequests,
                errorCount: state.errorCount,
                cooldownUntil: state.cooldownUntil > Date.now()
                    ? new Date(state.cooldownUntil).toISOString()
                    : null,
                lastUsed: state.lastUsed > 0
                    ? new Date(state.lastUsed).toISOString()
                    : null,
            };
        }

        return status;
    }

    getRecentReroutes(limit = 10): RerouteEvent[] {
        return this.rerouteHistory.slice(-limit);
    }

    getAvailableKeyCount(): number {
        const now = Date.now();
        return Array.from(this.providerKeys.values()).filter(
            k => k.status !== ProviderKeyStatus.COOLDOWN || k.cooldownUntil < now
        ).length;
    }
}

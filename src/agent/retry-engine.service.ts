import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorType, AgentError, RETRYABLE_ERRORS, REPLAN_ERRORS } from '../common/types';
import { AgentException } from '../common/exceptions';
import { calculateBackoff, sleep } from '../common/utils';
import { MetricsService } from '../observability/metrics.service';
import { TracingService } from '../observability/tracing.service';

export interface RetryDecision {
    action: 'retry' | 'replan' | 'fail';
    delay?: number;
    reason: string;
    modifiedParams?: Record<string, unknown>;
}

export interface RetryContext {
    taskId: string;
    attempt: number;
    maxAttempts: number;
    error: AgentError;
    startTime: number;
    timeoutMs: number;
}

@Injectable()
export class RetryEngineService {
    private readonly logger = new Logger(RetryEngineService.name);
    private readonly baseDelayMs: number;
    private readonly maxDelayMs: number;

    constructor(
        private configService: ConfigService,
        private metricsService: MetricsService,
        private tracingService: TracingService,
    ) {
        this.baseDelayMs = 1000;
        this.maxDelayMs = 30000;
    }

    decide(context: RetryContext): RetryDecision {
        const { error, attempt, maxAttempts, startTime, timeoutMs } = context;

        // Check if we've exceeded max attempts
        if (attempt >= maxAttempts) {
            return {
                action: 'fail',
                reason: `Max retries (${maxAttempts}) exceeded`,
            };
        }

        // Check if we've exceeded timeout
        const elapsed = Date.now() - startTime;
        if (elapsed > timeoutMs * 0.9) {
            return {
                action: 'fail',
                reason: `Approaching timeout (${elapsed}ms of ${timeoutMs}ms)`,
            };
        }

        // Check if error is terminal (not retryable)
        if (!error.retryable) {
            return {
                action: 'fail',
                reason: `Non-retryable error: ${error.type}`,
            };
        }

        // Decide between retry and replan
        if (error.shouldReplan) {
            return {
                action: 'replan',
                reason: `Replanning due to: ${error.type}`,
            };
        }

        // Calculate delay with exponential backoff and jitter
        const delay = calculateBackoff(attempt, this.baseDelayMs, this.maxDelayMs);

        // Special handling for specific error types
        const modifiedParams = this.getModifiedParams(error);

        return {
            action: 'retry',
            delay,
            reason: `Retrying after ${error.type}`,
            modifiedParams,
        };
    }

    async executeWithRetry<T>(
        taskId: string,
        operation: (attempt: number, params?: Record<string, unknown>) => Promise<T>,
        options: {
            maxAttempts?: number;
            timeoutMs?: number;
            onRetry?: (decision: RetryDecision, attempt: number) => void;
        } = {},
    ): Promise<T> {
        const maxAttempts: number = options.maxAttempts ?? (this.configService.get<number>('MAX_RETRIES') ?? 3);
        const timeoutMs: number = options.timeoutMs ?? (this.configService.get<number>('MAX_EXECUTION_TIME_MS') ?? 60000);
        const startTime = Date.now();

        let lastError: AgentError | null = null;
        let modifiedParams: Record<string, unknown> | undefined;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                return await operation(attempt, modifiedParams);
            } catch (error: any) {
                const agentError = error instanceof AgentException
                    ? error.toAgentError()
                    : {
                        type: ErrorType.UNKNOWN,
                        message: error.message,
                        retryable: false,
                        shouldReplan: false,
                    };

                lastError = agentError;

                const context: RetryContext = {
                    taskId,
                    attempt,
                    maxAttempts,
                    error: agentError,
                    startTime,
                    timeoutMs,
                };

                const decision = this.decide(context);

                // Record metrics
                this.metricsService.recordRetry(agentError.type, decision.action as 'retry' | 'replan');

                // Emit trace event
                await this.tracingService.emitRetry(taskId, attempt, decision.reason);

                if (decision.action === 'fail') {
                    this.logger.warn(`Failing after attempt ${attempt}: ${decision.reason}`);
                    break;
                }

                if (decision.action === 'replan') {
                    this.logger.log(`Replan triggered: ${decision.reason}`);
                    await this.tracingService.emitReplan(taskId, decision.reason);
                    // Caller should handle replan - throw special error
                    throw new AgentException(
                        ErrorType.VALIDATION_ERROR,
                        `Replan required: ${decision.reason}`,
                        { originalError: agentError, attempt },
                    );
                }

                // Retry with delay
                if (options.onRetry) {
                    options.onRetry(decision, attempt);
                }

                this.logger.debug(`Retry attempt ${attempt + 1} after ${decision.delay}ms`);
                modifiedParams = decision.modifiedParams;

                if (decision.delay) {
                    await sleep(decision.delay);
                }
            }
        }

        // All retries exhausted
        throw AgentException.maxRetriesExceeded(maxAttempts);
    }

    private getModifiedParams(error: AgentError): Record<string, unknown> | undefined {
        switch (error.type) {
            case ErrorType.TOOL_TIMEOUT:
                // Increase timeout for next attempt
                return { timeoutMultiplier: 1.5 };

            case ErrorType.LLM_CONTEXT_OVERFLOW:
                // Reduce context for next attempt
                return { truncateContext: true, maxContextTokens: 4096 };

            case ErrorType.LLM_RATE_LIMIT:
                // Switch provider if possible
                return { preferAlternateProvider: true };

            default:
                return undefined;
        }
    }

    classifyError(error: Error): ErrorType {
        const message = error.message.toLowerCase();

        if (message.includes('rate limit') || message.includes('429')) {
            return ErrorType.LLM_RATE_LIMIT;
        }
        if (message.includes('timeout') || message.includes('timed out')) {
            return ErrorType.TOOL_TIMEOUT;
        }
        if (message.includes('not found')) {
            return ErrorType.TOOL_NOT_FOUND;
        }
        if (message.includes('context length') || message.includes('token limit')) {
            return ErrorType.LLM_CONTEXT_OVERFLOW;
        }
        if (message.includes('validation') || message.includes('invalid')) {
            return ErrorType.VALIDATION_ERROR;
        }
        if (message.includes('schema') || message.includes('mismatch')) {
            return ErrorType.SCHEMA_MISMATCH;
        }

        return ErrorType.UNKNOWN;
    }
}

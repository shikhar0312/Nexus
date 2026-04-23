import { ErrorType, AgentError, RETRYABLE_ERRORS, REPLAN_ERRORS } from './types';

export class AgentException extends Error {
    public readonly errorType: ErrorType;
    public readonly retryable: boolean;
    public readonly shouldReplan: boolean;
    public readonly details?: unknown;

    constructor(
        type: ErrorType,
        message: string,
        details?: unknown,
    ) {
        super(message);
        this.name = 'AgentException';
        this.errorType = type;
        this.retryable = RETRYABLE_ERRORS.has(type);
        this.shouldReplan = REPLAN_ERRORS.has(type);
        this.details = details;
    }

    toAgentError(): AgentError {
        return {
            type: this.errorType,
            message: this.message,
            details: this.details,
            stack: this.stack,
            retryable: this.retryable,
            shouldReplan: this.shouldReplan,
        };
    }

    static fromError(error: Error, type: ErrorType = ErrorType.UNKNOWN): AgentException {
        if (error instanceof AgentException) {
            return error;
        }
        return new AgentException(type, error.message, { originalError: error.name });
    }

    static validationError(message: string, details?: unknown): AgentException {
        return new AgentException(ErrorType.VALIDATION_ERROR, message, details);
    }

    static toolTimeout(toolName: string, timeoutMs: number): AgentException {
        return new AgentException(
            ErrorType.TOOL_TIMEOUT,
            `Tool '${toolName}' timed out after ${timeoutMs}ms`,
            { toolName, timeoutMs },
        );
    }

    static toolNotFound(toolName: string): AgentException {
        return new AgentException(
            ErrorType.TOOL_NOT_FOUND,
            `Tool '${toolName}' not found in registry`,
            { toolName },
        );
    }

    static toolExecutionError(toolName: string, error: Error): AgentException {
        return new AgentException(
            ErrorType.TOOL_EXECUTION_ERROR,
            `Tool '${toolName}' execution failed: ${error.message}`,
            { toolName, originalError: error.message },
        );
    }

    static llmRateLimit(provider: string): AgentException {
        return new AgentException(
            ErrorType.LLM_RATE_LIMIT,
            `Rate limit exceeded for provider: ${provider}`,
            { provider },
        );
    }

    static llmContextOverflow(tokenCount: number, maxTokens: number): AgentException {
        return new AgentException(
            ErrorType.LLM_CONTEXT_OVERFLOW,
            `Context overflow: ${tokenCount} tokens exceeds limit of ${maxTokens}`,
            { tokenCount, maxTokens },
        );
    }

    static schemaMismatch(message: string, validationErrors?: unknown): AgentException {
        return new AgentException(
            ErrorType.SCHEMA_MISMATCH,
            message,
            { validationErrors },
        );
    }

    static maxRetriesExceeded(retryCount: number): AgentException {
        return new AgentException(
            ErrorType.MAX_RETRIES_EXCEEDED,
            `Maximum retries (${retryCount}) exceeded`,
            { retryCount },
        );
    }

    static budgetExhausted(metric: string, current: number, limit: number): AgentException {
        return new AgentException(
            ErrorType.BUDGET_EXHAUSTED,
            `Budget exhausted: ${metric} is ${current}, limit is ${limit}`,
            { metric, current, limit },
        );
    }

    static timeout(durationMs: number, maxMs: number): AgentException {
        return new AgentException(
            ErrorType.TIMEOUT,
            `Execution timed out after ${durationMs}ms (limit: ${maxMs}ms)`,
            { durationMs, maxMs },
        );
    }

    static llmError(message: string, details?: unknown): AgentException {
        return new AgentException(
            ErrorType.LLM_ERROR,
            message,
            details,
        );
    }
}

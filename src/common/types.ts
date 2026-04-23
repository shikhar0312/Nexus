import { z } from 'zod';

// ========================
// Execution States
// ========================

export enum ExecutionState {
    PENDING = 'PENDING',
    PLANNING = 'PLANNING',
    EXECUTING = 'EXECUTING',
    VALIDATING = 'VALIDATING',
    REPLANNING = 'REPLANNING',
    COMPLETED = 'COMPLETED',
    FAILED = 'FAILED',
}

// ========================
// Error Types
// ========================

export enum ErrorType {
    VALIDATION_ERROR = 'VALIDATION_ERROR',
    TOOL_TIMEOUT = 'TOOL_TIMEOUT',
    TOOL_NOT_FOUND = 'TOOL_NOT_FOUND',
    TOOL_EXECUTION_ERROR = 'TOOL_EXECUTION_ERROR',
    LLM_RATE_LIMIT = 'LLM_RATE_LIMIT',
    LLM_CONTEXT_OVERFLOW = 'LLM_CONTEXT_OVERFLOW',
    LLM_ERROR = 'LLM_ERROR',
    SCHEMA_MISMATCH = 'SCHEMA_MISMATCH',
    MAX_RETRIES_EXCEEDED = 'MAX_RETRIES_EXCEEDED',
    BUDGET_EXHAUSTED = 'BUDGET_EXHAUSTED',
    TIMEOUT = 'TIMEOUT',
    UNKNOWN = 'UNKNOWN',
}

export const RETRYABLE_ERRORS = new Set([
    ErrorType.VALIDATION_ERROR,
    ErrorType.TOOL_TIMEOUT,
    ErrorType.TOOL_EXECUTION_ERROR,
    ErrorType.LLM_RATE_LIMIT,
    ErrorType.LLM_CONTEXT_OVERFLOW,
    ErrorType.SCHEMA_MISMATCH,
]);

export const REPLAN_ERRORS = new Set([
    ErrorType.VALIDATION_ERROR,
    ErrorType.SCHEMA_MISMATCH,
    ErrorType.TOOL_NOT_FOUND,
]);

// ========================
// LLM Types
// ========================

export enum LLMProvider {
    // PAUSED: These providers are removed/paused - only GROQ is active
    OPENAI = 'openai',      // REMOVED
    ANTHROPIC = 'anthropic', // REMOVED
    GOOGLE = 'google',       // PAUSED - can be re-enabled
    GROQ = 'groq',           // ACTIVE
}

export interface LLMMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    toolCallId?: string;
    name?: string;
}

export interface LLMToolCall {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
}

export interface LLMResponse {
    content: string;
    toolCalls?: LLMToolCall[];
    usage: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
    provider: LLMProvider;
    model: string;
    latencyMs: number;
}

// ========================
// Tool Types
// ========================

export interface ToolDefinition {
    name: string;
    description: string;
    inputSchema: z.ZodSchema;
    outputSchema: z.ZodSchema;
    execute: (input: unknown) => Promise<unknown>;
    timeout?: number;
    retryable?: boolean;
}

export interface ToolResult {
    toolName: string;
    success: boolean;
    output?: unknown;
    error?: AgentError;
    latencyMs: number;
}

// ========================
// Agent Types
// ========================

export interface AgentError {
    type: ErrorType;
    message: string;
    details?: unknown;
    stack?: string;
    retryable: boolean;
    shouldReplan: boolean;
}

export interface ExecutionStep {
    id: string;
    type: 'llm_call' | 'tool_call' | 'validation';
    name: string;
    input?: unknown;
    output?: unknown;
    error?: AgentError;
    state: ExecutionState;
    startTime: number;
    endTime?: number;
    latencyMs?: number;
    retryCount: number;
}

export interface ExecutionContext {
    id: string;
    taskId: string;
    state: ExecutionState;
    messages: LLMMessage[];
    steps: ExecutionStep[];
    toolResults: Map<string, ToolResult>;
    currentStep: number;
    retryCount: number;
    totalToolCalls: number;
    totalTokens: number;
    estimatedCost: number;
    startTime: number;
    endTime?: number;
    error?: AgentError;
}

export interface ExecutionMetrics {
    taskId: string;
    totalDurationMs: number;
    llmDurationMs: number;
    toolDurationMs: number;
    overheadMs: number;
    toolCallCount: number;
    retryCount: number;
    totalTokens: number;
    estimatedCost: number;
    success: boolean;
    errorType?: ErrorType;
}

// ========================
// Request/Response Types
// ========================

export const TaskRequestSchema = z.object({
    task: z.string().min(1).max(10000),
    inputData: z.unknown().optional(),
    outputSchema: z.unknown().optional(),
    options: z
        .object({
            maxRetries: z.number().int().min(0).max(10).optional(),
            maxToolCalls: z.number().int().min(1).max(20).optional(),
            timeoutMs: z.number().int().min(1000).max(120000).optional(),
            provider: z.nativeEnum(LLMProvider).optional(),
            model: z.string().optional(),
        })
        .optional(),
});

export type TaskRequest = z.infer<typeof TaskRequestSchema>;

export interface TaskResponse {
    taskId: string;
    status: 'completed' | 'failed';
    result?: unknown;
    error?: {
        type: ErrorType;
        message: string;
        details?: unknown;
    };
    metrics: ExecutionMetrics;
    trace: ExecutionStep[];
}

// ========================
// Trace Types (for observability)
// ========================

export interface TraceEvent {
    timestamp: number;
    taskId: string;
    eventType: 'state_change' | 'tool_call' | 'llm_call' | 'error' | 'retry' | 'replan';
    data: Record<string, unknown>;
}

export interface ExecutionTrace {
    taskId: string;
    events: TraceEvent[];
    startTime: number;
    endTime?: number;
    finalState: ExecutionState;
    metrics: ExecutionMetrics;
}

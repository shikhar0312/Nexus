const API_BASE = '/api';

export interface Trace {
    taskId: string;
    events: TraceEvent[];
    startTime: number;
    endTime?: number;
    finalState: string;
    metrics: Metrics;
}

export interface TraceEvent {
    timestamp: number;
    taskId: string;
    eventType: string;
    data: Record<string, unknown>;
}

export interface Metrics {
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
    errorType?: string;
}

export interface Stats {
    totalTasks: number;
    completedTasks: number;
    failedTasks: number;
    successRate: string;
    avgDurationMs: number;
    totalTokens: number;
    totalCost: number;
    totalToolCalls: number;
    avgToolCallsPerTask: string;
}

export interface Tool {
    name: string;
    description: string;
}

export interface TaskRequest {
    task: string;
    inputData?: unknown;
    outputSchema?: unknown;
    options?: {
        maxRetries?: number;
        maxToolCalls?: number;
        timeoutMs?: number;
        provider?: string;
        model?: string;
    };
}

export interface TaskResponse {
    taskId: string;
    status: 'completed' | 'failed';
    result?: unknown;
    error?: {
        type: string;
        message: string;
        details?: unknown;
    };
    metrics: Metrics;
    trace: unknown[];
}

export async function fetchTraces(limit = 50): Promise<Trace[]> {
    const res = await fetch(`${API_BASE}/agent/traces?limit=${limit}`);
    if (!res.ok) throw new Error('Failed to fetch traces');
    return res.json();
}

export async function fetchTrace(taskId: string): Promise<Trace> {
    const res = await fetch(`${API_BASE}/agent/traces/${taskId}`);
    if (!res.ok) throw new Error('Failed to fetch trace');
    return res.json();
}

export async function fetchStats(): Promise<Stats> {
    const res = await fetch(`${API_BASE}/agent/stats`);
    if (!res.ok) throw new Error('Failed to fetch stats');
    return res.json();
}

export async function fetchTools(): Promise<Tool[]> {
    const res = await fetch(`${API_BASE}/agent/tools`);
    if (!res.ok) throw new Error('Failed to fetch tools');
    return res.json();
}

export async function executeTask(request: TaskRequest): Promise<TaskResponse> {
    const res = await fetch(`${API_BASE}/agent/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
    });
    if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to execute task');
    }
    return res.json();
}

export async function checkHealth(): Promise<boolean> {
    try {
        const res = await fetch(`${API_BASE}/health`);
        return res.ok;
    } catch {
        return false;
    }
}

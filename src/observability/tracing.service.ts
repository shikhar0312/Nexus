import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { TraceEvent, ExecutionTrace, ExecutionState, ExecutionMetrics } from '../common/types';
import { generateId } from '../common/utils';

@Injectable()
export class TracingService {
    private readonly TRACE_TTL = 3600; // 1 hour
    private readonly MAX_TRACES = 1000;

    constructor(private redisService: RedisService) { }

    async createTrace(taskId: string): Promise<void> {
        const trace: ExecutionTrace = {
            taskId,
            events: [],
            startTime: Date.now(),
            finalState: ExecutionState.PENDING,
            metrics: {
                taskId,
                totalDurationMs: 0,
                llmDurationMs: 0,
                toolDurationMs: 0,
                overheadMs: 0,
                toolCallCount: 0,
                retryCount: 0,
                totalTokens: 0,
                estimatedCost: 0,
                success: false,
            },
        };

        await this.redisService.set(`trace:${taskId}`, trace, this.TRACE_TTL);
        await this.addToRecentList(taskId);
    }

    async addEvent(taskId: string, event: Omit<TraceEvent, 'timestamp' | 'taskId'>): Promise<void> {
        const trace = await this.getTrace(taskId);
        if (!trace) return;

        const fullEvent: TraceEvent = {
            ...event,
            timestamp: Date.now(),
            taskId,
        };

        trace.events.push(fullEvent);
        await this.redisService.set(`trace:${taskId}`, trace, this.TRACE_TTL);
    }

    async updateMetrics(taskId: string, metrics: Partial<ExecutionMetrics>): Promise<void> {
        const trace = await this.getTrace(taskId);
        if (!trace) return;

        trace.metrics = { ...trace.metrics, ...metrics };
        await this.redisService.set(`trace:${taskId}`, trace, this.TRACE_TTL);
    }

    async completeTrace(taskId: string, finalState: ExecutionState, metrics: ExecutionMetrics): Promise<void> {
        const trace = await this.getTrace(taskId);
        if (!trace) return;

        trace.endTime = Date.now();
        trace.finalState = finalState;
        trace.metrics = metrics;

        await this.redisService.set(`trace:${taskId}`, trace, this.TRACE_TTL);
    }

    async getTrace(taskId: string): Promise<ExecutionTrace | null> {
        return this.redisService.get<ExecutionTrace>(`trace:${taskId}`);
    }

    async getRecentTraces(limit: number = 50): Promise<ExecutionTrace[]> {
        const taskIds = await this.redisService.lrange<string>('traces:recent', 0, limit - 1);
        const traces: ExecutionTrace[] = [];

        for (const taskId of taskIds) {
            const trace = await this.getTrace(taskId);
            if (trace) traces.push(trace);
        }

        return traces;
    }

    async getTracesByState(state: ExecutionState, limit: number = 50): Promise<ExecutionTrace[]> {
        const recentTraces = await this.getRecentTraces(limit * 2);
        return recentTraces.filter(t => t.finalState === state).slice(0, limit);
    }

    async deleteTrace(taskId: string): Promise<void> {
        await this.redisService.del(`trace:${taskId}`);
    }

    private async addToRecentList(taskId: string): Promise<void> {
        await this.redisService.lpush('traces:recent', taskId);
        // Trim to max traces
        const keys = await this.redisService.lrange<string>('traces:recent', 0, -1);
        if (keys.length > this.MAX_TRACES) {
            // Remove old traces
            const toRemove = keys.slice(this.MAX_TRACES);
            for (const id of toRemove) {
                await this.deleteTrace(id);
            }
        }
    }

    // Helper to emit state change events
    async emitStateChange(taskId: string, fromState: ExecutionState, toState: ExecutionState): Promise<void> {
        await this.addEvent(taskId, {
            eventType: 'state_change',
            data: { from: fromState, to: toState },
        });
    }

    async emitToolCall(taskId: string, toolName: string, input: unknown, output: unknown, success: boolean, durationMs: number): Promise<void> {
        await this.addEvent(taskId, {
            eventType: 'tool_call',
            data: { toolName, input, output, success, durationMs },
        });
    }

    async emitLlmCall(taskId: string, provider: string, model: string, tokens: number, durationMs: number): Promise<void> {
        await this.addEvent(taskId, {
            eventType: 'llm_call',
            data: { provider, model, tokens, durationMs },
        });
    }

    async emitError(taskId: string, errorType: string, message: string, details?: unknown): Promise<void> {
        await this.addEvent(taskId, {
            eventType: 'error',
            data: { errorType, message, details },
        });
    }

    async emitRetry(taskId: string, attempt: number, reason: string): Promise<void> {
        await this.addEvent(taskId, {
            eventType: 'retry',
            data: { attempt, reason },
        });
    }

    async emitReplan(taskId: string, reason: string, newPlan?: string): Promise<void> {
        await this.addEvent(taskId, {
            eventType: 'replan',
            data: { reason, newPlan },
        });
    }

    async emitReroute(
        taskId: string,
        fromKey: string,
        toKey: string,
        error: string,
        action: string,
    ): Promise<void> {
        await this.addEvent(taskId, {
            eventType: 'reroute' as any,
            data: { fromKey, toKey, error, action },
        });
    }
}

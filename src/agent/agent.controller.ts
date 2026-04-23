import { Controller, Post, Get, Body, Param, Query, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody, ApiResponse, ApiParam, ApiQuery } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsString, IsOptional, IsObject, IsNumber, IsInt, Min, Max, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AgentOrchestratorService } from './agent-orchestrator.service';
import { TracingService } from '../observability/tracing.service';
import { MetricsService } from '../observability/metrics.service';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { TaskRequest, TaskRequestSchema, TaskResponse, ExecutionState } from '../common/types';
import { z } from 'zod';

// DTOs
class ExecuteTaskOptionsDto {
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(10)
    maxRetries?: number;

    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(20)
    maxToolCalls?: number;

    @IsOptional()
    @IsInt()
    @Min(1000)
    @Max(120000)
    timeoutMs?: number;

    @IsOptional()
    @IsString()
    provider?: string;

    @IsOptional()
    @IsString()
    model?: string;
}

class ExecuteTaskDto {
    @IsString()
    task!: string;

    @IsOptional()
    inputData?: unknown;

    @IsOptional()
    outputSchema?: unknown;

    @IsOptional()
    @ValidateNested()
    @Type(() => ExecuteTaskOptionsDto)
    options?: ExecuteTaskOptionsDto;
}

@ApiTags('agent')
@Controller('agent')
export class AgentController {
    constructor(
        private orchestrator: AgentOrchestratorService,
        private tracingService: TracingService,
        private metricsService: MetricsService,
        private toolRegistry: ToolRegistryService,
        private llmGateway: LlmGatewayService,
    ) { }

    @Post('execute')
    @HttpCode(HttpStatus.OK)
    @Throttle({ default: { limit: 10, ttl: 60000 } })
    @ApiOperation({ summary: 'Execute a task with the agent' })
    @ApiBody({ type: ExecuteTaskDto })
    @ApiResponse({ status: 200, description: 'Task executed successfully' })
    @ApiResponse({ status: 400, description: 'Invalid request' })
    @ApiResponse({ status: 429, description: 'Rate limit exceeded' })
    async executeTask(@Body() body: ExecuteTaskDto): Promise<TaskResponse> {
        // Validate request
        const validated = TaskRequestSchema.parse(body);
        return this.orchestrator.executeTask(validated);
    }

    @Get('traces')
    @ApiOperation({ summary: 'Get recent execution traces' })
    @ApiQuery({ name: 'limit', required: false, type: Number })
    @ApiQuery({ name: 'state', required: false, enum: ExecutionState })
    async getTraces(
        @Query('limit') limit?: number,
        @Query('state') state?: ExecutionState,
    ) {
        if (state) {
            return this.tracingService.getTracesByState(state, limit || 50);
        }
        return this.tracingService.getRecentTraces(limit || 50);
    }

    @Get('traces/:taskId')
    @ApiOperation({ summary: 'Get a specific execution trace' })
    @ApiParam({ name: 'taskId', description: 'Task ID' })
    async getTrace(@Param('taskId') taskId: string) {
        const trace = await this.tracingService.getTrace(taskId);
        if (!trace) {
            return { error: 'Trace not found' };
        }
        return trace;
    }

    @Get('tools')
    @ApiOperation({ summary: 'List all available tools' })
    async listTools() {
        return this.toolRegistry.list();
    }

    @Get('tools/:name')
    @ApiOperation({ summary: 'Get details of a specific tool' })
    @ApiParam({ name: 'name', description: 'Tool name' })
    async getTool(@Param('name') name: string) {
        try {
            const tool = this.toolRegistry.get(name);
            return {
                name: tool.name,
                description: tool.description,
                timeout: tool.timeout,
                retryable: tool.retryable,
            };
        } catch {
            return { error: 'Tool not found' };
        }
    }

    @Get('metrics')
    @ApiOperation({ summary: 'Get current metrics as JSON' })
    async getMetrics() {
        return this.metricsService.getMetricsJson();
    }

    @Get('providers')
    @ApiOperation({ summary: 'Get LLM provider status (multi-key routing)' })
    async getProviderStatus() {
        return {
            availableProviders: this.llmGateway.getAvailableProviders(),
            keyStatus: this.llmGateway.getProviderStatus(),
        };
    }

    @Get('reroutes')
    @ApiOperation({ summary: 'Get recent provider reroutes' })
    @ApiQuery({ name: 'limit', required: false, type: Number })
    async getRecentReroutes(@Query('limit') limit?: number) {
        return this.llmGateway.getRecentReroutes(limit || 10);
    }

    @Get('stats')
    @ApiOperation({ summary: 'Get aggregated statistics' })
    async getStats() {
        const traces = await this.tracingService.getRecentTraces(100);

        const completed = traces.filter(t => t.finalState === ExecutionState.COMPLETED);
        const failed = traces.filter(t => t.finalState === ExecutionState.FAILED);

        const avgDuration = completed.length > 0
            ? completed.reduce((sum, t) => sum + t.metrics.totalDurationMs, 0) / completed.length
            : 0;

        const totalTokens = traces.reduce((sum, t) => sum + t.metrics.totalTokens, 0);
        const totalCost = traces.reduce((sum, t) => sum + t.metrics.estimatedCost, 0);
        const totalToolCalls = traces.reduce((sum, t) => sum + t.metrics.toolCallCount, 0);

        return {
            totalTasks: traces.length,
            completedTasks: completed.length,
            failedTasks: failed.length,
            successRate: traces.length > 0 ? (completed.length / traces.length * 100).toFixed(1) + '%' : '0%',
            avgDurationMs: Math.round(avgDuration),
            totalTokens,
            totalCost: Math.round(totalCost * 10000) / 10000,
            totalToolCalls,
            avgToolCallsPerTask: traces.length > 0 ? (totalToolCalls / traces.length).toFixed(1) : '0',
        };
    }
}

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { ToolExecutorService } from '../tools/tool-executor.service';
import { ValidationService } from '../validation/validation.service';
import { MetricsService } from '../observability/metrics.service';
import { TracingService } from '../observability/tracing.service';
import { RetryEngineService } from './retry-engine.service';
import { PlannerService, ExecutionPlan } from './planner.service';
import {
    TaskRequest,
    TaskResponse,
    ExecutionContext,
    ExecutionState,
    ExecutionStep,
    ExecutionMetrics,
    LLMMessage,
    LLMProvider,
    ErrorType,
} from '../common/types';
import { AgentException } from '../common/exceptions';
import { generateId, calculateCost } from '../common/utils';
import { z } from 'zod';

@Injectable()
export class AgentOrchestratorService {
    private readonly logger = new Logger(AgentOrchestratorService.name);

    constructor(
        private configService: ConfigService,
        private llmGateway: LlmGatewayService,
        private toolRegistry: ToolRegistryService,
        private toolExecutor: ToolExecutorService,
        private validationService: ValidationService,
        private metricsService: MetricsService,
        private tracingService: TracingService,
        private retryEngine: RetryEngineService,
        private plannerService: PlannerService,
    ) { }

    async executeTask(request: TaskRequest): Promise<TaskResponse> {
        const taskId = generateId('task');
        const startTime = Date.now();

        // Initialize metrics tracking
        this.metricsService.incrementActiveRequests();
        await this.tracingService.createTrace(taskId);

        let context: ExecutionContext = this.createContext(taskId, request);
        let llmDurationMs = 0;
        let toolDurationMs = 0;

        try {
            // State: PLANNING
            await this.transitionState(context, ExecutionState.PLANNING);

            const plan = await this.plannerService.createPlan(
                request.task,
                request.inputData ? JSON.stringify(request.inputData) : undefined,
            );

            this.logger.debug(`Plan created: ${plan.reasoning}`);

            // State: EXECUTING
            await this.transitionState(context, ExecutionState.EXECUTING);

            // Build system prompt with tool definitions
            const tools = this.toolRegistry.getAll();
            const systemPrompt = this.buildSystemPrompt(request, tools);

            context.messages = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: this.buildUserPrompt(request) },
            ];

            // Main execution loop
            let replanCount = 0;
            const maxReplans = 2;

            while (context.state !== ExecutionState.COMPLETED && context.state !== ExecutionState.FAILED) {
                // Check budget constraints
                this.checkBudget(context, request);

                // Call LLM with tools
                const llmStartTime = Date.now();
                const response = await this.llmGateway.completeWithTools(
                    context.messages,
                    tools,
                    {
                        provider: request.options?.provider,
                        model: request.options?.model,
                        temperature: 0.7,
                    },
                );
                llmDurationMs += Date.now() - llmStartTime;

                // Update tokens and cost
                context.totalTokens += response.usage.totalTokens;
                context.estimatedCost += calculateCost(
                    response.provider,
                    response.model,
                    response.usage.promptTokens,
                    response.usage.completionTokens,
                );

                // Record LLM metrics
                this.metricsService.recordLlmCall(
                    response.provider,
                    response.model,
                    response.latencyMs,
                    { prompt: response.usage.promptTokens, completion: response.usage.completionTokens },
                );
                await this.tracingService.emitLlmCall(
                    taskId,
                    response.provider,
                    response.model,
                    response.usage.totalTokens,
                    response.latencyMs,
                );

                // Handle tool calls if present
                if (response.toolCalls && response.toolCalls.length > 0) {
                    const toolStartTime = Date.now();

                    for (const toolCall of response.toolCalls) {
                        context.totalToolCalls++;

                        const result = await this.toolExecutor.execute(toolCall);
                        toolDurationMs += result.latencyMs;

                        // Record tool metrics
                        this.metricsService.recordToolCall(
                            toolCall.name,
                            result.success ? 'success' : 'failed',
                            result.latencyMs,
                        );
                        await this.tracingService.emitToolCall(
                            taskId,
                            toolCall.name,
                            toolCall.arguments,
                            result.output,
                            result.success,
                            result.latencyMs,
                        );

                        // Add tool result to messages
                        context.messages.push({
                            role: 'assistant',
                            content: '',
                        });
                        context.messages.push({
                            role: 'tool',
                            content: JSON.stringify(result.success ? result.output : { error: result.error?.message }),
                            toolCallId: toolCall.id,
                            name: toolCall.name,
                        });

                        // Handle tool failure
                        if (!result.success && result.error) {
                            if (result.error.shouldReplan && replanCount < maxReplans) {
                                replanCount++;
                                await this.transitionState(context, ExecutionState.REPLANNING);

                                const newPlan = await this.plannerService.replan(
                                    request.task,
                                    plan,
                                    result.error.message,
                                );

                                context.messages.push({
                                    role: 'user',
                                    content: `Previous approach failed: ${result.error.message}. New plan: ${newPlan.reasoning}. Please try again.`,
                                });

                                await this.transitionState(context, ExecutionState.EXECUTING);
                                break;
                            }
                        }
                    }

                    toolDurationMs += Date.now() - toolStartTime - response.toolCalls.reduce((sum, tc) => {
                        const result = context.toolResults.get(tc.id);
                        return sum + (result?.latencyMs || 0);
                    }, 0);

                } else if (response.content) {
                    // No tool calls - LLM provided final answer
                    await this.transitionState(context, ExecutionState.VALIDATING);

                    // Validate output if schema provided
                    let finalResult: unknown = response.content;

                    if (request.outputSchema) {
                        const schema = this.parseOutputSchema(request.outputSchema);
                        if (schema) {
                            // Try to extract JSON from response
                            const jsonMatch = response.content.match(/```(?:json)?\s*([\s\S]*?)```/) ||
                                response.content.match(/\{[\s\S]*\}/);

                            if (jsonMatch) {
                                try {
                                    const parsed = JSON.parse(jsonMatch[1] || jsonMatch[0]);
                                    const validation = this.validationService.validate(schema, parsed);

                                    if (validation.success) {
                                        finalResult = validation.data;
                                    } else if (replanCount < maxReplans) {
                                        // Validation failed - replan
                                        replanCount++;
                                        const errorSummary = this.validationService.generateErrorSummary(validation.errors!);

                                        context.messages.push({
                                            role: 'user',
                                            content: `Your response didn't match the required schema. ${errorSummary}\n\nPlease provide a valid response.`,
                                        });

                                        await this.transitionState(context, ExecutionState.REPLANNING);
                                        await this.transitionState(context, ExecutionState.EXECUTING);
                                        continue;
                                    }
                                } catch (e) {
                                    // JSON parse failed
                                    if (replanCount < maxReplans) {
                                        replanCount++;
                                        context.messages.push({
                                            role: 'user',
                                            content: `Could not parse your response as JSON. Please provide a valid JSON response matching the schema.`,
                                        });
                                        continue;
                                    }
                                }
                            }
                        }
                    }

                    // Complete successfully
                    await this.transitionState(context, ExecutionState.COMPLETED);
                    context.endTime = Date.now();

                    const metrics = this.buildMetrics(context, llmDurationMs, toolDurationMs, true);
                    await this.tracingService.completeTrace(taskId, ExecutionState.COMPLETED, metrics);

                    this.metricsService.recordRequest('success', 'task', metrics.totalDurationMs);
                    this.metricsService.decrementActiveRequests();

                    return {
                        taskId,
                        status: 'completed',
                        result: finalResult,
                        metrics,
                        trace: context.steps,
                    };
                }
            }

            // Should not reach here normally
            throw new Error('Execution loop ended unexpectedly');

        } catch (error: any) {
            this.logger.error(`Task ${taskId} failed: ${error.message}`, error.stack);

            await this.transitionState(context, ExecutionState.FAILED);
            await this.tracingService.emitError(taskId, error.errorType || ErrorType.UNKNOWN, error.message);

            context.endTime = Date.now();
            context.error = error instanceof AgentException
                ? error.toAgentError()
                : { type: ErrorType.UNKNOWN, message: error.message, retryable: false, shouldReplan: false };

            const metrics = this.buildMetrics(context, llmDurationMs, toolDurationMs, false);
            await this.tracingService.completeTrace(taskId, ExecutionState.FAILED, metrics);

            this.metricsService.recordRequest('failed', 'task', metrics.totalDurationMs);
            this.metricsService.recordError(context.error.type, 'orchestrator');
            this.metricsService.decrementActiveRequests();

            return {
                taskId,
                status: 'failed',
                error: {
                    type: context.error.type,
                    message: context.error.message,
                    details: context.error.details,
                },
                metrics,
                trace: context.steps,
            };
        }
    }

    private createContext(taskId: string, request: TaskRequest): ExecutionContext {
        return {
            id: generateId('ctx'),
            taskId,
            state: ExecutionState.PENDING,
            messages: [],
            steps: [],
            toolResults: new Map(),
            currentStep: 0,
            retryCount: 0,
            totalToolCalls: 0,
            totalTokens: 0,
            estimatedCost: 0,
            startTime: Date.now(),
        };
    }

    private async transitionState(context: ExecutionContext, newState: ExecutionState): Promise<void> {
        const oldState = context.state;
        context.state = newState;

        const step: ExecutionStep = {
            id: generateId('step'),
            type: 'llm_call',
            name: `${oldState} -> ${newState}`,
            state: newState,
            startTime: Date.now(),
            retryCount: 0,
        };
        context.steps.push(step);

        await this.tracingService.emitStateChange(context.taskId, oldState, newState);
        this.logger.debug(`Task ${context.taskId}: ${oldState} -> ${newState}`);
    }

    private buildSystemPrompt(request: TaskRequest, tools: any[]): string {
        const toolList = tools.map(t => `- ${t.name}: ${t.description}`).join('\n');

        let prompt = `You are an intelligent agent that completes tasks by using tools. You have access to the following tools:

${toolList}

Instructions:
1. Analyze the task carefully
2. Use the appropriate tools to complete the task
3. If a tool fails, try an alternative approach
4. Provide the final result in a clear format`;

        if (request.outputSchema) {
            prompt += `\n\n5. Your final response MUST be valid JSON matching this schema:\n${JSON.stringify(request.outputSchema, null, 2)}`;
        }

        return prompt;
    }

    private buildUserPrompt(request: TaskRequest): string {
        let prompt = `Task: ${request.task}`;

        if (request.inputData) {
            prompt += `\n\nInput Data:\n${JSON.stringify(request.inputData, null, 2)}`;
        }

        return prompt;
    }

    private checkBudget(context: ExecutionContext, request: TaskRequest): void {
        const maxToolCalls: number = request.options?.maxToolCalls ??
            (this.configService.get<number>('MAX_TOOL_CALLS') ?? 10);
        const maxTimeMs: number = request.options?.timeoutMs ??
            (this.configService.get<number>('MAX_EXECUTION_TIME_MS') ?? 60000);

        if (context.totalToolCalls >= maxToolCalls) {
            throw AgentException.budgetExhausted('toolCalls', context.totalToolCalls, maxToolCalls);
        }

        const elapsed = Date.now() - context.startTime;
        if (elapsed >= maxTimeMs) {
            throw AgentException.timeout(elapsed, maxTimeMs);
        }
    }

    private parseOutputSchema(schema: unknown): z.ZodSchema | null {
        // If it's already a Zod schema, return it
        if (schema && typeof schema === 'object' && '_def' in schema) {
            return schema as z.ZodSchema;
        }

        // If it's a JSON Schema, create a basic validator
        // For production, you'd want a full JSON Schema to Zod converter
        return null;
    }

    private buildMetrics(
        context: ExecutionContext,
        llmDurationMs: number,
        toolDurationMs: number,
        success: boolean,
    ): ExecutionMetrics {
        const totalDurationMs = (context.endTime || Date.now()) - context.startTime;
        const overheadMs = totalDurationMs - llmDurationMs - toolDurationMs;

        return {
            taskId: context.taskId,
            totalDurationMs,
            llmDurationMs,
            toolDurationMs,
            overheadMs,
            toolCallCount: context.totalToolCalls,
            retryCount: context.retryCount,
            totalTokens: context.totalTokens,
            estimatedCost: context.estimatedCost,
            success,
            errorType: context.error?.type,
        };
    }
}

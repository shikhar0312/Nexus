import { Injectable, Logger } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ValidationService } from '../validation/validation.service';
import { ToolResult, LLMToolCall } from '../common/types';
import { AgentException } from '../common/exceptions';
import { withTimeout, measureTime, generateId } from '../common/utils';

@Injectable()
export class ToolExecutorService {
    private readonly logger = new Logger(ToolExecutorService.name);
    private readonly defaultTimeout = 30000; // 30 seconds

    constructor(
        private toolRegistry: ToolRegistryService,
        private validationService: ValidationService,
    ) { }

    /**
     * Execute a single tool call
     */
    async execute(toolCall: LLMToolCall): Promise<ToolResult> {
        const startTime = performance.now();
        const { name, arguments: args } = toolCall;

        this.logger.debug(`Executing tool: ${name}`, { args });

        try {
            // Get tool definition
            const tool = this.toolRegistry.get(name);

            // Validate input
            const validatedInput = this.validationService.validateOrThrow(
                tool.inputSchema,
                args,
            );

            // Execute with timeout
            const timeout = tool.timeout || this.defaultTimeout;
            const { result: output, durationMs } = await measureTime(async () => {
                return withTimeout(
                    () => tool.execute(validatedInput),
                    timeout,
                    `Tool '${name}' timed out after ${timeout}ms`,
                );
            });

            // Validate output
            const outputValidation = this.validationService.validate(
                tool.outputSchema,
                output,
            );

            if (!outputValidation.success) {
                this.logger.warn(`Tool output validation failed: ${name}`, {
                    errors: outputValidation.errors,
                });
                // Don't fail, but log the validation issue
            }

            this.logger.debug(`Tool ${name} completed in ${durationMs}ms`);

            return {
                toolName: name,
                success: true,
                output,
                latencyMs: durationMs,
            };
        } catch (error: any) {
            const latencyMs = Math.round(performance.now() - startTime);

            this.logger.error(`Tool ${name} failed: ${error.message}`);

            const agentError =
                error instanceof AgentException
                    ? error.toAgentError()
                    : AgentException.toolExecutionError(name, error).toAgentError();

            return {
                toolName: name,
                success: false,
                error: agentError,
                latencyMs,
            };
        }
    }

    /**
     * Execute multiple tool calls in parallel
     */
    async executeParallel(toolCalls: LLMToolCall[]): Promise<ToolResult[]> {
        const promises = toolCalls.map((tc) => this.execute(tc));
        return Promise.all(promises);
    }

    /**
     * Execute tool calls sequentially
     */
    async executeSequential(toolCalls: LLMToolCall[]): Promise<ToolResult[]> {
        const results: ToolResult[] = [];

        for (const toolCall of toolCalls) {
            const result = await this.execute(toolCall);
            results.push(result);

            // Stop on first failure if needed
            if (!result.success && !this.shouldContinueOnError(toolCall.name)) {
                break;
            }
        }

        return results;
    }

    /**
     * Execute a tool with retry
     */
    async executeWithRetry(
        toolCall: LLMToolCall,
        maxRetries: number = 3,
    ): Promise<ToolResult> {
        let lastResult: ToolResult | null = null;

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            lastResult = await this.execute(toolCall);

            if (lastResult.success) {
                return lastResult;
            }

            // Check if retryable
            if (!lastResult.error?.retryable) {
                return lastResult;
            }

            if (attempt < maxRetries) {
                // Exponential backoff
                const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
                await new Promise((resolve) => setTimeout(resolve, delay));
                this.logger.debug(`Retrying tool ${toolCall.name}, attempt ${attempt + 1}`);
            }
        }

        return lastResult!;
    }

    /**
     * Format tool results for LLM context
     */
    formatResultsForLLM(results: ToolResult[]): string[] {
        return results.map((result) => {
            if (result.success) {
                return JSON.stringify({
                    tool: result.toolName,
                    success: true,
                    result: result.output,
                });
            } else {
                return JSON.stringify({
                    tool: result.toolName,
                    success: false,
                    error: result.error?.message,
                });
            }
        });
    }

    private shouldContinueOnError(toolName: string): boolean {
        // Define tools that should not stop execution on error
        const nonCriticalTools = ['search', 'log', 'notify'];
        return nonCriticalTools.some((t) => toolName.toLowerCase().includes(t));
    }
}

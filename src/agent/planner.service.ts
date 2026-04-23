import { Injectable, Logger } from '@nestjs/common';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { LLMMessage, ToolDefinition } from '../common/types';

export interface ExecutionPlan {
    steps: PlanStep[];
    estimatedToolCalls: number;
    reasoning: string;
}

export interface PlanStep {
    description: string;
    toolName?: string;
    expectedOutput?: string;
}

@Injectable()
export class PlannerService {
    private readonly logger = new Logger(PlannerService.name);

    constructor(
        private llmGateway: LlmGatewayService,
        private toolRegistry: ToolRegistryService,
    ) { }

    async createPlan(task: string, context?: string): Promise<ExecutionPlan> {
        const tools = this.toolRegistry.getAll();
        const toolDescriptions = tools
            .map(t => `- ${t.name}: ${t.description}`)
            .join('\n');

        const systemPrompt = `You are a task planner. Given a task, create an execution plan using the available tools.

Available tools:
${toolDescriptions}

Respond with a JSON object containing:
{
  "reasoning": "Brief explanation of your approach",
  "steps": [
    {
      "description": "What this step does",
      "toolName": "tool_name or null if no tool needed",
      "expectedOutput": "What you expect from this step"
    }
  ],
  "estimatedToolCalls": number
}`;

        const messages: LLMMessage[] = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: context ? `Context: ${context}\n\nTask: ${task}` : `Task: ${task}` },
        ];

        try {
            const response = await this.llmGateway.complete(messages, {
                temperature: 0.3,
                maxTokens: 1000,
            });

            // Parse the response
            const jsonMatch = response.content.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                return this.createDefaultPlan(task);
            }

            const plan = JSON.parse(jsonMatch[0]);
            return {
                steps: plan.steps || [],
                estimatedToolCalls: plan.estimatedToolCalls || plan.steps?.length || 1,
                reasoning: plan.reasoning || 'No reasoning provided',
            };
        } catch (error) {
            this.logger.warn('Failed to create plan, using default', error);
            return this.createDefaultPlan(task);
        }
    }

    async replan(
        task: string,
        previousPlan: ExecutionPlan,
        error: string,
        context?: string,
    ): Promise<ExecutionPlan> {
        const tools = this.toolRegistry.getAll();
        const toolDescriptions = tools
            .map(t => `- ${t.name}: ${t.description}`)
            .join('\n');

        const systemPrompt = `You are a task planner. The previous plan failed. Create a new plan that avoids the error.

Available tools:
${toolDescriptions}

Previous plan: ${JSON.stringify(previousPlan.steps)}
Error: ${error}

Create a modified plan that addresses the error. Respond with JSON:
{
  "reasoning": "How you're addressing the error",
  "steps": [...],
  "estimatedToolCalls": number
}`;

        const messages: LLMMessage[] = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: context ? `Context: ${context}\n\nTask: ${task}` : `Task: ${task}` },
        ];

        try {
            const response = await this.llmGateway.complete(messages, {
                temperature: 0.4,
                maxTokens: 1000,
            });

            const jsonMatch = response.content.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                return this.createDefaultPlan(task);
            }

            return JSON.parse(jsonMatch[0]);
        } catch (error) {
            this.logger.warn('Failed to replan, using simplified approach', error);
            return this.createSimplifiedPlan(task);
        }
    }

    private createDefaultPlan(task: string): ExecutionPlan {
        return {
            steps: [
                { description: 'Execute the task directly', expectedOutput: 'Task result' },
            ],
            estimatedToolCalls: 3,
            reasoning: 'Using direct execution approach',
        };
    }

    private createSimplifiedPlan(task: string): ExecutionPlan {
        return {
            steps: [
                { description: 'Break down the task into smaller parts' },
                { description: 'Execute each part sequentially' },
                { description: 'Combine results' },
            ],
            estimatedToolCalls: 2,
            reasoning: 'Using simplified approach after replan failure',
        };
    }
}

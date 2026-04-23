import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolDefinition } from '../../common/types';

@Injectable()
export class CalculatorTool {
    getTools(): ToolDefinition[] {
        return [this.calculateTool(), this.statisticsTool()];
    }

    private calculateTool(): ToolDefinition {
        return {
            name: 'calculate',
            description: 'Perform mathematical calculations',
            inputSchema: z.object({
                expression: z.string().describe('Math expression (e.g., "2 + 2", "sqrt(16)")'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                result: z.number().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { expression: string }) => {
                try {
                    const sanitized = input.expression.replace(/\s+/g, '').toLowerCase();
                    if (/[;{}[\]\\]/.test(sanitized)) {
                        return { success: false, error: 'Invalid characters' };
                    }

                    const mathExpr = sanitized
                        .replace(/sqrt\(/g, 'Math.sqrt(')
                        .replace(/pow\(/g, 'Math.pow(')
                        .replace(/abs\(/g, 'Math.abs(')
                        .replace(/round\(/g, 'Math.round(')
                        .replace(/pi/g, 'Math.PI')
                        .replace(/(\d+)%/g, '($1/100)');

                    const result = new Function(`"use strict"; return (${mathExpr})`)();
                    if (typeof result !== 'number' || !isFinite(result)) {
                        return { success: false, error: 'Invalid result' };
                    }
                    return { success: true, result: Math.round(result * 1e6) / 1e6 };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
        };
    }

    private statisticsTool(): ToolDefinition {
        return {
            name: 'statistics',
            description: 'Calculate statistics for numbers',
            inputSchema: z.object({
                numbers: z.array(z.number()).describe('Numbers to analyze'),
                operations: z.array(z.enum(['mean', 'median', 'min', 'max', 'sum', 'std'])).optional(),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                results: z.record(z.number()).optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { numbers: number[]; operations?: string[] }) => {
                try {
                    const nums = input.numbers;
                    if (!nums.length) return { success: false, error: 'Empty array' };

                    const sorted = [...nums].sort((a, b) => a - b);
                    const sum = nums.reduce((a, b) => a + b, 0);
                    const mean = sum / nums.length;
                    const ops = input.operations || ['mean', 'median', 'min', 'max'];
                    const results: Record<string, number> = {};

                    for (const op of ops) {
                        if (op === 'mean') results.mean = mean;
                        if (op === 'median') {
                            const mid = Math.floor(sorted.length / 2);
                            results.median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
                        }
                        if (op === 'min') results.min = sorted[0];
                        if (op === 'max') results.max = sorted[sorted.length - 1];
                        if (op === 'sum') results.sum = sum;
                        if (op === 'std') {
                            const sqDiffs = nums.map(n => Math.pow(n - mean, 2));
                            results.std = Math.sqrt(sqDiffs.reduce((a, b) => a + b, 0) / nums.length);
                        }
                    }

                    return { success: true, results };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
        };
    }
}

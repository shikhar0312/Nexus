import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolDefinition } from '../../common/types';

@Injectable()
export class TextProcessingTool {
    getTools(): ToolDefinition[] {
        return [this.summarizeTool(), this.searchTool(), this.transformTool()];
    }

    private summarizeTool(): ToolDefinition {
        return {
            name: 'summarize_text',
            description: 'Summarize text by extracting key sentences',
            inputSchema: z.object({
                text: z.string().describe('Text to summarize'),
                maxSentences: z.number().default(3).describe('Max sentences in summary'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                summary: z.string().optional(),
                wordCount: z.number().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { text: string; maxSentences?: number }) => {
                try {
                    const sentences = input.text
                        .replace(/\s+/g, ' ')
                        .split(/(?<=[.!?])\s+/)
                        .filter(s => s.trim().length > 10);

                    const maxSent = input.maxSentences || 3;
                    const summary = sentences.slice(0, maxSent).join(' ');

                    return {
                        success: true,
                        summary,
                        wordCount: summary.split(/\s+/).length,
                    };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
        };
    }

    private searchTool(): ToolDefinition {
        return {
            name: 'search_text',
            description: 'Search for patterns or keywords in text',
            inputSchema: z.object({
                text: z.string().describe('Text to search'),
                query: z.string().describe('Search query or regex pattern'),
                isRegex: z.boolean().default(false),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                matches: z.array(z.object({
                    text: z.string(),
                    position: z.number(),
                })).optional(),
                count: z.number().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { text: string; query: string; isRegex?: boolean }) => {
                try {
                    const pattern = input.isRegex
                        ? new RegExp(input.query, 'gi')
                        : new RegExp(input.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

                    const matches: Array<{ text: string; position: number }> = [];
                    let match;

                    while ((match = pattern.exec(input.text)) !== null) {
                        matches.push({ text: match[0], position: match.index });
                        if (matches.length >= 100) break;
                    }

                    return { success: true, matches, count: matches.length };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
        };
    }

    private transformTool(): ToolDefinition {
        return {
            name: 'transform_text',
            description: 'Transform text (case, replace, split)',
            inputSchema: z.object({
                text: z.string().describe('Text to transform'),
                operation: z.enum(['uppercase', 'lowercase', 'titlecase', 'reverse', 'split']),
                options: z.object({
                    find: z.string().optional(),
                    replace: z.string().optional(),
                    delimiter: z.string().optional(),
                }).optional(),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                result: z.union([z.string(), z.array(z.string())]).optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { text: string; operation: string; options?: Record<string, string> }) => {
                try {
                    let result: string | string[];

                    switch (input.operation) {
                        case 'uppercase':
                            result = input.text.toUpperCase();
                            break;
                        case 'lowercase':
                            result = input.text.toLowerCase();
                            break;
                        case 'titlecase':
                            result = input.text.replace(/\w\S*/g, t =>
                                t.charAt(0).toUpperCase() + t.substr(1).toLowerCase()
                            );
                            break;
                        case 'reverse':
                            result = input.text.split('').reverse().join('');
                            break;
                        case 'split':
                            result = input.text.split(input.options?.delimiter || ' ');
                            break;
                        default:
                            return { success: false, error: 'Unknown operation' };
                    }

                    return { success: true, result };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
        };
    }
}

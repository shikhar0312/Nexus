import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolDefinition } from '../../common/types';

@Injectable()
export class ParserTool {
    getTools(): ToolDefinition[] {
        return [
            this.parseJsonTool(),
            this.parseCsvTool(),
            this.extractFieldsTool(),
            this.cleanTextTool(),
        ];
    }

    private parseJsonTool(): ToolDefinition {
        return {
            name: 'parse_json',
            description: 'Parse a JSON string and extract data. Handles malformed JSON gracefully.',
            inputSchema: z.object({
                jsonString: z.string().describe('The JSON string to parse'),
                path: z.string().optional().describe('Optional JSONPath to extract specific data'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                data: z.unknown().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { jsonString: string; path?: string }) => {
                try {
                    // Try to fix common JSON issues
                    let cleaned = input.jsonString
                        .replace(/,\s*}/g, '}')  // Remove trailing commas before }
                        .replace(/,\s*]/g, ']')  // Remove trailing commas before ]
                        .replace(/'/g, '"')       // Replace single quotes with double
                        .trim();

                    // Handle JSON wrapped in markdown code blocks
                    const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
                    if (codeBlockMatch) {
                        cleaned = codeBlockMatch[1].trim();
                    }

                    const data = JSON.parse(cleaned);

                    // Handle path extraction
                    if (input.path) {
                        const extracted = this.extractPath(data, input.path);
                        return { success: true, data: extracted };
                    }

                    return { success: true, data };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
            retryable: true,
        };
    }

    private parseCsvTool(): ToolDefinition {
        return {
            name: 'parse_csv',
            description: 'Parse CSV data into an array of objects',
            inputSchema: z.object({
                csvData: z.string().describe('The CSV data to parse'),
                delimiter: z.string().default(',').describe('Field delimiter'),
                hasHeader: z.boolean().default(true).describe('Whether the first row contains headers'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                data: z.array(z.record(z.string())).optional(),
                rowCount: z.number().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { csvData: string; delimiter?: string; hasHeader?: boolean }) => {
                try {
                    const delimiter = input.delimiter || ',';
                    const lines = input.csvData.trim().split('\n').map((l) => l.trim()).filter(Boolean);

                    if (lines.length === 0) {
                        return { success: true, data: [], rowCount: 0 };
                    }

                    const parseRow = (row: string): string[] => {
                        const result: string[] = [];
                        let current = '';
                        let inQuotes = false;

                        for (let i = 0; i < row.length; i++) {
                            const char = row[i];
                            if (char === '"') {
                                inQuotes = !inQuotes;
                            } else if (char === delimiter && !inQuotes) {
                                result.push(current.trim());
                                current = '';
                            } else {
                                current += char;
                            }
                        }
                        result.push(current.trim());
                        return result;
                    };

                    const headers = input.hasHeader !== false
                        ? parseRow(lines[0])
                        : parseRow(lines[0]).map((_, i) => `column_${i}`);

                    const dataLines = input.hasHeader !== false ? lines.slice(1) : lines;

                    const data = dataLines.map((line) => {
                        const values = parseRow(line);
                        const obj: Record<string, string> = {};
                        headers.forEach((header, i) => {
                            obj[header] = values[i] || '';
                        });
                        return obj;
                    });

                    return { success: true, data, rowCount: data.length };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 10000,
            retryable: true,
        };
    }

    private extractFieldsTool(): ToolDefinition {
        return {
            name: 'extract_fields',
            description: 'Extract specific fields from messy text using patterns',
            inputSchema: z.object({
                text: z.string().describe('The text to extract from'),
                fields: z.array(z.object({
                    name: z.string().describe('Field name'),
                    pattern: z.string().optional().describe('Regex pattern to match'),
                    type: z.enum(['email', 'phone', 'date', 'number', 'url', 'custom']).describe('Type of field'),
                })).describe('Fields to extract'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                extracted: z.record(z.array(z.string())).optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { text: string; fields: Array<{ name: string; pattern?: string; type: string }> }) => {
                try {
                    const patterns: Record<string, RegExp> = {
                        email: /[\w.-]+@[\w.-]+\.\w+/gi,
                        phone: /(?:\+?1[-.]?)?\(?\d{3}\)?[-.]?\d{3}[-.]?\d{4}/gi,
                        date: /\d{1,4}[-/]\d{1,2}[-/]\d{1,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\s+\d{2,4}/gi,
                        number: /-?\d+(?:,\d{3})*(?:\.\d+)?/gi,
                        url: /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi,
                    };

                    const extracted: Record<string, string[]> = {};

                    for (const field of input.fields) {
                        const pattern = field.type === 'custom' && field.pattern
                            ? new RegExp(field.pattern, 'gi')
                            : patterns[field.type];

                        if (pattern) {
                            const matches = input.text.match(pattern) || [];
                            extracted[field.name] = [...new Set(matches)]; // Remove duplicates
                        }
                    }

                    return { success: true, extracted };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
            retryable: true,
        };
    }

    private cleanTextTool(): ToolDefinition {
        return {
            name: 'clean_text',
            description: 'Clean and normalize messy text data',
            inputSchema: z.object({
                text: z.string().describe('Text to clean'),
                options: z.object({
                    removeHtml: z.boolean().default(true).describe('Remove HTML tags'),
                    normalizeWhitespace: z.boolean().default(true).describe('Normalize whitespace'),
                    toLowerCase: z.boolean().default(false).describe('Convert to lowercase'),
                    removeSpecialChars: z.boolean().default(false).describe('Remove special characters'),
                    trimLines: z.boolean().default(true).describe('Trim each line'),
                }).optional(),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                cleaned: z.string().optional(),
                originalLength: z.number().optional(),
                cleanedLength: z.number().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { text: string; options?: Record<string, boolean> }) => {
                try {
                    let result = input.text;
                    const opts = input.options || {};

                    if (opts.removeHtml !== false) {
                        result = result.replace(/<[^>]*>/g, '');
                    }

                    if (opts.normalizeWhitespace !== false) {
                        result = result.replace(/\s+/g, ' ');
                    }

                    if (opts.toLowerCase) {
                        result = result.toLowerCase();
                    }

                    if (opts.removeSpecialChars) {
                        result = result.replace(/[^\w\s]/g, '');
                    }

                    if (opts.trimLines !== false) {
                        result = result.split('\n').map((l) => l.trim()).join('\n');
                    }

                    result = result.trim();

                    return {
                        success: true,
                        cleaned: result,
                        originalLength: input.text.length,
                        cleanedLength: result.length,
                    };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
            retryable: true,
        };
    }

    private extractPath(obj: unknown, path: string): unknown {
        const parts = path.split('.').filter(Boolean);
        let current: unknown = obj;

        for (const part of parts) {
            if (current === null || current === undefined) {
                return undefined;
            }

            // Handle array index
            const arrayMatch = part.match(/^(\w+)\[(\d+)\]$/);
            if (arrayMatch) {
                const [, key, index] = arrayMatch;
                current = (current as Record<string, unknown>)[key];
                if (Array.isArray(current)) {
                    current = current[parseInt(index)];
                }
            } else {
                current = (current as Record<string, unknown>)[part];
            }
        }

        return current;
    }
}

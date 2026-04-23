import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolDefinition } from '../../common/types';

@Injectable()
export class ApiTool {
    getTools(): ToolDefinition[] {
        return [
            this.httpRequestTool(),
        ];
    }

    private httpRequestTool(): ToolDefinition {
        return {
            name: 'http_request',
            description: 'Make an HTTP request to an external API',
            inputSchema: z.object({
                url: z.string().url().describe('The URL to request'),
                method: z.enum(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']).default('GET'),
                headers: z.record(z.string()).optional().describe('Request headers'),
                body: z.unknown().optional().describe('Request body (for POST/PUT/PATCH)'),
                timeout: z.number().default(10000).describe('Request timeout in ms'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                status: z.number().optional(),
                data: z.unknown().optional(),
                headers: z.record(z.string()).optional(),
                error: z.string().optional(),
            }),
            execute: async (input: {
                url: string;
                method?: string;
                headers?: Record<string, string>;
                body?: unknown;
                timeout?: number;
            }) => {
                try {
                    const controller = new AbortController();
                    const timeoutId = setTimeout(
                        () => controller.abort(),
                        input.timeout || 10000,
                    );

                    const response = await fetch(input.url, {
                        method: input.method || 'GET',
                        headers: {
                            'Content-Type': 'application/json',
                            ...input.headers,
                        },
                        body: input.body ? JSON.stringify(input.body) : undefined,
                        signal: controller.signal,
                    });

                    clearTimeout(timeoutId);

                    let data: unknown;
                    const contentType = response.headers.get('content-type');
                    if (contentType?.includes('application/json')) {
                        data = await response.json();
                    } else {
                        data = await response.text();
                    }

                    const responseHeaders: Record<string, string> = {};
                    response.headers.forEach((value, key) => {
                        responseHeaders[key] = value;
                    });

                    return {
                        success: response.ok,
                        status: response.status,
                        data,
                        headers: responseHeaders,
                    };
                } catch (error: any) {
                    if (error.name === 'AbortError') {
                        return { success: false, error: 'Request timed out' };
                    }
                    return { success: false, error: error.message };
                }
            },
            timeout: 30000,
            retryable: true,
        };
    }
}

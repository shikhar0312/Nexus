import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolDefinition } from '../../common/types';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class DatabaseTool {
    // In-memory store for demo (would be replaced with real DB)
    private store: Map<string, Map<string, unknown>> = new Map();

    constructor(private redisService: RedisService) { }

    getTools(): ToolDefinition[] {
        return [
            this.storeTool(),
            this.retrieveTool(),
            this.queryTool(),
            this.deleteTool(),
            this.listCollectionsTool(),
        ];
    }

    private storeTool(): ToolDefinition {
        return {
            name: 'db_store',
            description: 'Store a record in the database',
            inputSchema: z.object({
                collection: z.string().describe('Collection/table name'),
                id: z.string().describe('Unique record ID'),
                data: z.record(z.unknown()).describe('Data to store'),
                ttlSeconds: z.number().optional().describe('Time-to-live in seconds'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                id: z.string().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: {
                collection: string;
                id: string;
                data: Record<string, unknown>;
                ttlSeconds?: number;
            }) => {
                try {
                    // Store in Redis
                    const key = `db:${input.collection}:${input.id}`;
                    await this.redisService.set(key, input.data, input.ttlSeconds);

                    // Track in collection index
                    const indexKey = `db:${input.collection}:_index`;
                    await this.redisService.hset(indexKey, input.id, Date.now().toString());

                    // Also store in memory for quick access
                    if (!this.store.has(input.collection)) {
                        this.store.set(input.collection, new Map());
                    }
                    this.store.get(input.collection)!.set(input.id, input.data);

                    return { success: true, id: input.id };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
            retryable: true,
        };
    }

    private retrieveTool(): ToolDefinition {
        return {
            name: 'db_retrieve',
            description: 'Retrieve a record from the database by ID',
            inputSchema: z.object({
                collection: z.string().describe('Collection/table name'),
                id: z.string().describe('Record ID to retrieve'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                data: z.record(z.unknown()).optional(),
                found: z.boolean().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { collection: string; id: string }) => {
                try {
                    const key = `db:${input.collection}:${input.id}`;
                    const data = await this.redisService.get<Record<string, unknown>>(key);

                    if (data) {
                        return { success: true, data, found: true };
                    }

                    // Check in-memory store as fallback
                    const memData = this.store.get(input.collection)?.get(input.id);
                    if (memData) {
                        return { success: true, data: memData as Record<string, unknown>, found: true };
                    }

                    return { success: true, found: false };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
            retryable: true,
        };
    }

    private queryTool(): ToolDefinition {
        return {
            name: 'db_query',
            description: 'Query records from a collection with filters',
            inputSchema: z.object({
                collection: z.string().describe('Collection/table name'),
                filter: z.record(z.unknown()).optional().describe('Filter criteria'),
                limit: z.number().default(10).describe('Maximum records to return'),
                offset: z.number().default(0).describe('Number of records to skip'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                data: z.array(z.record(z.unknown())).optional(),
                total: z.number().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: {
                collection: string;
                filter?: Record<string, unknown>;
                limit?: number;
                offset?: number;
            }) => {
                try {
                    const limit = input.limit || 10;
                    const offset = input.offset || 0;

                    // Get all keys in collection
                    const pattern = `db:${input.collection}:*`;
                    const keys = await this.redisService.keys(pattern);
                    const recordKeys = keys.filter((k) => !k.endsWith('_index'));

                    // Retrieve all records
                    const records: Array<Record<string, unknown> & { _id: string }> = [];
                    for (const key of recordKeys) {
                        const data = await this.redisService.get<Record<string, unknown>>(key);
                        if (data) {
                            const id = key.split(':').pop()!;
                            records.push({ ...data, _id: id });
                        }
                    }

                    // Apply filter if provided
                    let filtered = records;
                    if (input.filter && Object.keys(input.filter).length > 0) {
                        filtered = records.filter((record) => {
                            return Object.entries(input.filter!).every(([key, value]) => {
                                return record[key] === value;
                            });
                        });
                    }

                    // Apply pagination
                    const paginated = filtered.slice(offset, offset + limit);

                    return {
                        success: true,
                        data: paginated,
                        total: filtered.length,
                    };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 10000,
            retryable: true,
        };
    }

    private deleteTool(): ToolDefinition {
        return {
            name: 'db_delete',
            description: 'Delete a record from the database',
            inputSchema: z.object({
                collection: z.string().describe('Collection/table name'),
                id: z.string().describe('Record ID to delete'),
            }),
            outputSchema: z.object({
                success: z.boolean(),
                deleted: z.boolean().optional(),
                error: z.string().optional(),
            }),
            execute: async (input: { collection: string; id: string }) => {
                try {
                    const key = `db:${input.collection}:${input.id}`;
                    const exists = await this.redisService.exists(key);

                    if (exists) {
                        await this.redisService.del(key);
                        this.store.get(input.collection)?.delete(input.id);
                        return { success: true, deleted: true };
                    }

                    return { success: true, deleted: false };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
            retryable: true,
        };
    }

    private listCollectionsTool(): ToolDefinition {
        return {
            name: 'db_list_collections',
            description: 'List all available collections in the database',
            inputSchema: z.object({}),
            outputSchema: z.object({
                success: z.boolean(),
                collections: z.array(z.string()).optional(),
                error: z.string().optional(),
            }),
            execute: async () => {
                try {
                    const keys = await this.redisService.keys('db:*:_index');
                    const collections = keys.map((k) => k.split(':')[1]);

                    // Add in-memory collections
                    for (const col of this.store.keys()) {
                        if (!collections.includes(col)) {
                            collections.push(col);
                        }
                    }

                    return { success: true, collections };
                } catch (error: any) {
                    return { success: false, error: error.message };
                }
            },
            timeout: 5000,
            retryable: true,
        };
    }
}

import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

interface RegisteredSchema {
    name: string;
    schema: z.ZodSchema;
    description?: string;
    version: string;
}

@Injectable()
export class SchemaRegistry {
    private readonly logger = new Logger(SchemaRegistry.name);
    private schemas: Map<string, RegisteredSchema> = new Map();

    /**
     * Register a schema with a unique name
     */
    register(
        name: string,
        schema: z.ZodSchema,
        options?: { description?: string; version?: string },
    ): void {
        const key = this.getKey(name, options?.version);

        if (this.schemas.has(key)) {
            this.logger.warn(`Schema '${key}' is being overwritten`);
        }

        this.schemas.set(key, {
            name,
            schema,
            description: options?.description,
            version: options?.version || '1.0',
        });

        this.logger.debug(`Registered schema: ${key}`);
    }

    /**
     * Get a schema by name
     */
    get(name: string, version?: string): z.ZodSchema | undefined {
        const key = this.getKey(name, version);
        return this.schemas.get(key)?.schema;
    }

    /**
     * Get schema with metadata
     */
    getWithMetadata(name: string, version?: string): RegisteredSchema | undefined {
        const key = this.getKey(name, version);
        return this.schemas.get(key);
    }

    /**
     * Check if a schema exists
     */
    has(name: string, version?: string): boolean {
        const key = this.getKey(name, version);
        return this.schemas.has(key);
    }

    /**
     * List all registered schemas
     */
    list(): { name: string; version: string; description?: string }[] {
        return Array.from(this.schemas.values()).map((s) => ({
            name: s.name,
            version: s.version,
            description: s.description,
        }));
    }

    /**
     * Remove a schema
     */
    remove(name: string, version?: string): boolean {
        const key = this.getKey(name, version);
        return this.schemas.delete(key);
    }

    /**
     * Clear all schemas
     */
    clear(): void {
        this.schemas.clear();
        this.logger.debug('All schemas cleared');
    }

    private getKey(name: string, version?: string): string {
        return version ? `${name}@${version}` : name;
    }
}

// Common reusable schemas
export const CommonSchemas = {
    // Pagination
    Pagination: z.object({
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(100).default(20),
    }),

    // Date range
    DateRange: z.object({
        startDate: z.string().datetime(),
        endDate: z.string().datetime(),
    }),

    // Email
    Email: z.string().email(),

    // URL
    Url: z.string().url(),

    // UUID
    Uuid: z.string().uuid(),

    // Non-empty string
    NonEmptyString: z.string().min(1),

    // Positive number
    PositiveNumber: z.number().positive(),

    // Phone number (basic)
    Phone: z.string().regex(/^\+?[1-9]\d{1,14}$/),

    // JSON string
    JsonString: z.string().refine(
        (val) => {
            try {
                JSON.parse(val);
                return true;
            } catch {
                return false;
            }
        },
        { message: 'Invalid JSON string' },
    ),

    // Safe string (no XSS)
    SafeString: z.string().refine(
        (val) => !/<script|javascript:|on\w+=/i.test(val),
        { message: 'String contains potentially unsafe content' },
    ),
};

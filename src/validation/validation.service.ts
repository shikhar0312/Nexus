import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { AgentException } from '../common/exceptions';

export interface ValidationResult<T = unknown> {
    success: boolean;
    data?: T;
    errors?: ValidationError[];
}

export interface ValidationError {
    path: string;
    message: string;
    code: string;
    expected?: string;
    received?: string;
}

@Injectable()
export class ValidationService {
    private readonly logger = new Logger(ValidationService.name);

    /**
     * Validate data against a Zod schema
     */
    validate<T>(schema: z.ZodSchema<T>, data: unknown): ValidationResult<T> {
        const result = schema.safeParse(data);

        if (result.success) {
            return {
                success: true,
                data: result.data,
            };
        }

        const errors = this.formatZodErrors(result.error);
        return {
            success: false,
            errors,
        };
    }

    /**
     * Validate and throw if invalid
     */
    validateOrThrow<T>(schema: z.ZodSchema<T>, data: unknown): T {
        const result = this.validate(schema, data);

        if (!result.success) {
            const errorMessage = result.errors!
                .map((e) => `${e.path}: ${e.message}`)
                .join('; ');

            throw AgentException.validationError(
                `Validation failed: ${errorMessage}`,
                { errors: result.errors },
            );
        }

        return result.data!;
    }

    /**
     * Validate JSON string against a schema
     */
    validateJson<T>(
        schema: z.ZodSchema<T>,
        json: string,
    ): ValidationResult<T> {
        try {
            const data = JSON.parse(json);
            return this.validate(schema, data);
        } catch (e) {
            return {
                success: false,
                errors: [
                    {
                        path: '',
                        message: 'Invalid JSON format',
                        code: 'invalid_json',
                    },
                ],
            };
        }
    }

    /**
     * Partial validation - allows missing required fields
     */
    validatePartial<T extends z.ZodObject<z.ZodRawShape>>(
        schema: T,
        data: unknown,
    ): ValidationResult<z.infer<T>> {
        const partialSchema = schema.partial();
        return this.validate(partialSchema, data);
    }

    /**
     * Validate with coercion - attempts to convert types
     */
    validateWithCoercion<T>(
        schema: z.ZodSchema<T>,
        data: unknown,
    ): ValidationResult<T> {
        try {
            // First try direct validation
            const result = this.validate(schema, data);
            if (result.success) return result;

            // Attempt basic coercion
            const coerced = this.attemptCoercion(data);
            return this.validate(schema, coerced);
        } catch {
            return {
                success: false,
                errors: [
                    {
                        path: '',
                        message: 'Coercion failed',
                        code: 'coercion_failed',
                    },
                ],
            };
        }
    }

    /**
     * Extract valid fields from partially valid data
     */
    extractValid<T extends z.ZodObject<z.ZodRawShape>>(
        schema: T,
        data: Record<string, unknown>,
    ): Partial<z.infer<T>> {
        const shape = schema.shape;
        const result: Record<string, unknown> = {};

        for (const [key, fieldSchema] of Object.entries(shape)) {
            if (key in data) {
                const fieldResult = this.validate(fieldSchema as z.ZodSchema, data[key]);
                if (fieldResult.success) {
                    result[key] = fieldResult.data;
                }
            }
        }

        return result as Partial<z.infer<T>>;
    }

    /**
     * Generate a human-readable error summary for LLM replanning
     */
    generateErrorSummary(errors: ValidationError[]): string {
        const lines = errors.map((e) => {
            let msg = `- Field "${e.path || 'root'}": ${e.message}`;
            if (e.expected && e.received) {
                msg += ` (expected ${e.expected}, got ${e.received})`;
            }
            return msg;
        });

        return `Validation errors:\n${lines.join('\n')}`;
    }

    private formatZodErrors(error: z.ZodError): ValidationError[] {
        return error.errors.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
            code: issue.code,
            expected: 'expected' in issue ? String(issue.expected) : undefined,
            received: 'received' in issue ? String(issue.received) : undefined,
        }));
    }

    private attemptCoercion(data: unknown): unknown {
        if (typeof data !== 'object' || data === null) {
            return data;
        }

        if (Array.isArray(data)) {
            return data.map((item) => this.attemptCoercion(item));
        }

        const result: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(data)) {
            if (typeof value === 'string') {
                // Try to coerce strings to numbers/booleans
                if (value === 'true') {
                    result[key] = true;
                } else if (value === 'false') {
                    result[key] = false;
                } else if (!isNaN(Number(value)) && value.trim() !== '') {
                    result[key] = Number(value);
                } else {
                    result[key] = value;
                }
            } else {
                result[key] = this.attemptCoercion(value);
            }
        }

        return result;
    }
}

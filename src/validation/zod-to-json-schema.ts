import { z } from 'zod';

/**
 * Convert a Zod schema to JSON Schema format
 * This is used for LLM tool definitions
 */
export function zodToJsonSchema(schema: z.ZodSchema): Record<string, unknown> {
    return convertZodType(schema);
}

function convertZodType(schema: z.ZodTypeAny): Record<string, unknown> {
    const typeName = schema._def.typeName;

    switch (typeName) {
        case 'ZodString':
            return handleZodString(schema as z.ZodString);
        case 'ZodNumber':
            return handleZodNumber(schema as z.ZodNumber);
        case 'ZodBoolean':
            return { type: 'boolean' };
        case 'ZodNull':
            return { type: 'null' };
        case 'ZodUndefined':
            return { type: 'null' };
        case 'ZodLiteral':
            return handleZodLiteral(schema as z.ZodLiteral<unknown>);
        case 'ZodEnum':
            return handleZodEnum(schema as z.ZodEnum<[string, ...string[]]>);
        case 'ZodNativeEnum':
            return handleZodNativeEnum(schema);
        case 'ZodArray':
            return handleZodArray(schema as z.ZodArray<z.ZodTypeAny>);
        case 'ZodObject':
            return handleZodObject(schema as z.ZodObject<z.ZodRawShape>);
        case 'ZodUnion':
            return handleZodUnion(schema as z.ZodUnion<z.ZodUnionOptions>);
        case 'ZodOptional':
            return convertZodType((schema as z.ZodOptional<z.ZodTypeAny>)._def.innerType);
        case 'ZodNullable':
            return handleZodNullable(schema as z.ZodNullable<z.ZodTypeAny>);
        case 'ZodDefault':
            return handleZodDefault(schema as z.ZodDefault<z.ZodTypeAny>);
        case 'ZodRecord':
            return handleZodRecord(schema as z.ZodRecord);
        case 'ZodTuple':
            return handleZodTuple(schema as z.ZodTuple);
        case 'ZodAny':
            return {};
        case 'ZodUnknown':
            return {};
        default:
            return { type: 'string' }; // Fallback
    }
}

function handleZodString(schema: z.ZodString): Record<string, unknown> {
    const result: Record<string, unknown> = { type: 'string' };

    for (const check of schema._def.checks) {
        switch (check.kind) {
            case 'min':
                result.minLength = check.value;
                break;
            case 'max':
                result.maxLength = check.value;
                break;
            case 'length':
                result.minLength = check.value;
                result.maxLength = check.value;
                break;
            case 'email':
                result.format = 'email';
                break;
            case 'url':
                result.format = 'uri';
                break;
            case 'uuid':
                result.format = 'uuid';
                break;
            case 'regex':
                result.pattern = check.regex.source;
                break;
            case 'datetime':
                result.format = 'date-time';
                break;
        }
    }

    return result;
}

function handleZodNumber(schema: z.ZodNumber): Record<string, unknown> {
    const result: Record<string, unknown> = { type: 'number' };

    for (const check of schema._def.checks) {
        switch (check.kind) {
            case 'int':
                result.type = 'integer';
                break;
            case 'min':
                if (check.inclusive) {
                    result.minimum = check.value;
                } else {
                    result.exclusiveMinimum = check.value;
                }
                break;
            case 'max':
                if (check.inclusive) {
                    result.maximum = check.value;
                } else {
                    result.exclusiveMaximum = check.value;
                }
                break;
            case 'multipleOf':
                result.multipleOf = check.value;
                break;
        }
    }

    return result;
}

function handleZodLiteral(schema: z.ZodLiteral<unknown>): Record<string, unknown> {
    const value = schema._def.value;
    const type = typeof value;

    return {
        type: type === 'number' ? 'number' : type === 'boolean' ? 'boolean' : 'string',
        const: value,
    };
}

function handleZodEnum(schema: z.ZodEnum<[string, ...string[]]>): Record<string, unknown> {
    return {
        type: 'string',
        enum: schema._def.values,
    };
}

function handleZodNativeEnum(schema: z.ZodTypeAny): Record<string, unknown> {
    const enumValues = Object.values(schema._def.values);
    return {
        type: typeof enumValues[0] === 'number' ? 'number' : 'string',
        enum: enumValues,
    };
}

function handleZodArray(schema: z.ZodArray<z.ZodTypeAny>): Record<string, unknown> {
    const result: Record<string, unknown> = {
        type: 'array',
        items: convertZodType(schema._def.type),
    };

    if (schema._def.minLength !== null) {
        result.minItems = schema._def.minLength.value;
    }
    if (schema._def.maxLength !== null) {
        result.maxItems = schema._def.maxLength.value;
    }

    return result;
}

function handleZodObject(schema: z.ZodObject<z.ZodRawShape>): Record<string, unknown> {
    const shape = schema._def.shape();
    const properties: Record<string, unknown> = {};
    const required: string[] = [];

    for (const [key, value] of Object.entries(shape)) {
        properties[key] = convertZodType(value as z.ZodTypeAny);

        // Check if field is required
        if (!isOptionalType(value as z.ZodTypeAny)) {
            required.push(key);
        }
    }

    const result: Record<string, unknown> = {
        type: 'object',
        properties,
    };

    if (required.length > 0) {
        result.required = required;
    }

    // Add description if available
    if (schema.description) {
        result.description = schema.description;
    }

    return result;
}

function handleZodUnion(schema: z.ZodUnion<z.ZodUnionOptions>): Record<string, unknown> {
    return {
        oneOf: schema._def.options.map((option: z.ZodTypeAny) => convertZodType(option)),
    };
}

function handleZodNullable(schema: z.ZodNullable<z.ZodTypeAny>): Record<string, unknown> {
    const innerSchema = convertZodType(schema._def.innerType);
    return {
        oneOf: [innerSchema, { type: 'null' }],
    };
}

function handleZodDefault(schema: z.ZodDefault<z.ZodTypeAny>): Record<string, unknown> {
    const innerSchema = convertZodType(schema._def.innerType);
    return {
        ...innerSchema,
        default: schema._def.defaultValue(),
    };
}

function handleZodRecord(schema: z.ZodRecord): Record<string, unknown> {
    return {
        type: 'object',
        additionalProperties: convertZodType(schema._def.valueType),
    };
}

function handleZodTuple(schema: z.ZodTuple): Record<string, unknown> {
    return {
        type: 'array',
        items: schema._def.items.map((item: z.ZodTypeAny) => convertZodType(item)),
        minItems: schema._def.items.length,
        maxItems: schema._def.items.length,
    };
}

function isOptionalType(schema: z.ZodTypeAny): boolean {
    const typeName = schema._def.typeName;

    if (typeName === 'ZodOptional' || typeName === 'ZodUndefined') {
        return true;
    }

    if (typeName === 'ZodDefault') {
        return true;
    }

    return false;
}

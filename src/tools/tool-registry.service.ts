import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ToolDefinition } from '../common/types';
import { AgentException } from '../common/exceptions';
import { ParserTool } from './implementations/parser.tool';
import { DatabaseTool } from './implementations/database.tool';
import { ApiTool } from './implementations/api.tool';
import { CalculatorTool } from './implementations/calculator.tool';
import { TextProcessingTool } from './implementations/text-processing.tool';

@Injectable()
export class ToolRegistryService implements OnModuleInit {
    private readonly logger = new Logger(ToolRegistryService.name);
    private tools: Map<string, ToolDefinition> = new Map();

    constructor(
        private parserTool: ParserTool,
        private databaseTool: DatabaseTool,
        private apiTool: ApiTool,
        private calculatorTool: CalculatorTool,
        private textProcessingTool: TextProcessingTool,
    ) { }

    onModuleInit() {
        // Register all built-in tools
        this.registerBuiltInTools();
        this.logger.log(`Registered ${this.tools.size} tools`);
    }

    private registerBuiltInTools() {
        // Parser tools
        for (const tool of this.parserTool.getTools()) {
            this.register(tool);
        }

        // Database tools
        for (const tool of this.databaseTool.getTools()) {
            this.register(tool);
        }

        // API tools
        for (const tool of this.apiTool.getTools()) {
            this.register(tool);
        }

        // Calculator tools
        for (const tool of this.calculatorTool.getTools()) {
            this.register(tool);
        }

        // Text processing tools
        for (const tool of this.textProcessingTool.getTools()) {
            this.register(tool);
        }
    }

    /**
     * Register a new tool
     */
    register(tool: ToolDefinition): void {
        if (this.tools.has(tool.name)) {
            this.logger.warn(`Tool '${tool.name}' is being overwritten`);
        }

        this.tools.set(tool.name, tool);
        this.logger.debug(`Registered tool: ${tool.name}`);
    }

    /**
     * Get a tool by name
     */
    get(name: string): ToolDefinition {
        const tool = this.tools.get(name);
        if (!tool) {
            throw AgentException.toolNotFound(name);
        }
        return tool;
    }

    /**
     * Check if a tool exists
     */
    has(name: string): boolean {
        return this.tools.has(name);
    }

    /**
     * Get all registered tools
     */
    getAll(): ToolDefinition[] {
        return Array.from(this.tools.values());
    }

    /**
     * Get tool definitions formatted for LLM
     */
    getToolDefinitionsForLLM(): {
        name: string;
        description: string;
        inputSchema: unknown;
    }[] {
        return this.getAll().map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
        }));
    }

    /**
     * Find tools matching capabilities
     */
    findByCapability(keywords: string[]): ToolDefinition[] {
        const lowerKeywords = keywords.map((k) => k.toLowerCase());

        return this.getAll().filter((tool) => {
            const searchText = `${tool.name} ${tool.description}`.toLowerCase();
            return lowerKeywords.some((kw) => searchText.includes(kw));
        });
    }

    /**
     * Unregister a tool
     */
    unregister(name: string): boolean {
        return this.tools.delete(name);
    }

    /**
     * Get tool count
     */
    count(): number {
        return this.tools.size;
    }

    /**
     * List tool names and descriptions
     */
    list(): { name: string; description: string }[] {
        return this.getAll().map((t) => ({
            name: t.name,
            description: t.description,
        }));
    }
}

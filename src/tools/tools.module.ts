import { Module } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ToolExecutorService } from './tool-executor.service';
import { ParserTool } from './implementations/parser.tool';
import { DatabaseTool } from './implementations/database.tool';
import { ApiTool } from './implementations/api.tool';
import { CalculatorTool } from './implementations/calculator.tool';
import { TextProcessingTool } from './implementations/text-processing.tool';

@Module({
    providers: [
        ToolRegistryService,
        ToolExecutorService,
        ParserTool,
        DatabaseTool,
        ApiTool,
        CalculatorTool,
        TextProcessingTool,
    ],
    exports: [ToolRegistryService, ToolExecutorService],
})
export class ToolsModule { }

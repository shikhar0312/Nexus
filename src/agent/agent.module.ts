import { Module } from '@nestjs/common';
import { AgentController } from './agent.controller';
import { AgentOrchestratorService } from './agent-orchestrator.service';
import { RetryEngineService } from './retry-engine.service';
import { PlannerService } from './planner.service';
import { LlmModule } from '../llm/llm.module';
import { ToolsModule } from '../tools/tools.module';

@Module({
    imports: [LlmModule, ToolsModule],
    controllers: [AgentController],
    providers: [AgentOrchestratorService, RetryEngineService, PlannerService],
    exports: [AgentOrchestratorService],
})
export class AgentModule { }


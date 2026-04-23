import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LlmGatewayService } from './llm-gateway.service';
import { LlmRouterService } from './llm-router.service';
// Individual providers are now managed by the Router
// import { GroqProvider } from './providers/groq.provider';

@Module({
    imports: [ConfigModule],
    providers: [
        LlmRouterService,
        LlmGatewayService,
    ],
    exports: [LlmGatewayService, LlmRouterService],
})
export class LlmModule { }

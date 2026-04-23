import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AgentModule } from './agent/agent.module';
import { ToolsModule } from './tools/tools.module';
import { LlmModule } from './llm/llm.module';
import { ValidationModule } from './validation/validation.module';
import { ObservabilityModule } from './observability/observability.module';
import { RedisModule } from './redis/redis.module';
import { HealthController } from './health.controller';

@Module({
    imports: [
        // Configuration
        ConfigModule.forRoot({
            isGlobal: true,
            envFilePath: ['.env', '.env.local'],
        }),

        // Rate limiting
        ThrottlerModule.forRoot([
            {
                name: 'short',
                ttl: 1000,
                limit: 10,
            },
            {
                name: 'medium',
                ttl: 10000,
                limit: 50,
            },
            {
                name: 'long',
                ttl: 60000,
                limit: 100,
            },
        ]),

        // Core modules
        RedisModule,
        ObservabilityModule,
        ValidationModule,
        LlmModule,
        ToolsModule,
        AgentModule,
    ],
    controllers: [HealthController],
})
export class AppModule { }

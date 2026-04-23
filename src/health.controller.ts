import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { RedisService } from './redis/redis.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
    constructor(private readonly redisService: RedisService) { }

    @Get()
    @ApiOperation({ summary: 'Health check endpoint' })
    async check() {
        const redisHealthy = await this.redisService.ping();

        return {
            status: redisHealthy ? 'healthy' : 'degraded',
            timestamp: new Date().toISOString(),
            version: '1.0.0',
            services: {
                redis: redisHealthy ? 'up' : 'down',
            },
        };
    }

    @Get('ready')
    @ApiOperation({ summary: 'Readiness probe' })
    async ready() {
        return { ready: true };
    }

    @Get('live')
    @ApiOperation({ summary: 'Liveness probe' })
    live() {
        return { live: true };
    }
}

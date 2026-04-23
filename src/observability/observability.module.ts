import { Module, Global } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { TracingService } from './tracing.service';
import { LoggerService } from './logger.service';

@Global()
@Module({
    providers: [MetricsService, TracingService, LoggerService],
    exports: [MetricsService, TracingService, LoggerService],
})
export class ObservabilityModule { }

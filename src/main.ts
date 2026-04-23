import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { MetricsService } from './observability/metrics.service';

async function bootstrap() {
    const app = await NestFactory.create(AppModule, {
        logger: ['error', 'warn', 'log', 'debug', 'verbose'],
    });

    // Global validation pipe
    app.useGlobalPipes(
        new ValidationPipe({
            whitelist: true,
            forbidNonWhitelisted: true,
            transform: true,
            transformOptions: {
                enableImplicitConversion: true,
            },
        }),
    );

    // CORS for dashboard
    app.enableCors({
        origin: ['http://localhost:5173', 'http://localhost:3001'],
        credentials: true,
    });

    // Swagger documentation
    const config = new DocumentBuilder()
        .setTitle('Nexus Agent API')
        .setDescription('Nexus — Production-grade AI agent with self-healing capabilities')
        .setVersion('1.0')
        .addTag('agent', 'Agent execution endpoints')
        .addTag('tools', 'Tool registry endpoints')
        .addTag('observability', 'Metrics and tracing endpoints')
        .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);

    // Start metrics server on separate port
    const metricsService = app.get(MetricsService);
    await metricsService.startMetricsServer();

    const port = process.env.PORT || 3000;
    await app.listen(port);

    console.log(`🚀 Nexus Agent running on: http://localhost:${port}`);
    console.log(`📊 Metrics available on: http://localhost:${process.env.METRICS_PORT || 9090}/metrics`);
    console.log(`📖 API Documentation: http://localhost:${port}/api`);
}

bootstrap();

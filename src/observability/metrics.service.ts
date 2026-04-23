import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as client from 'prom-client';
import * as http from 'http';

@Injectable()
export class MetricsService {
    private readonly logger = new Logger(MetricsService.name);
    private metricsServer: http.Server | null = null;

    // Counters
    public readonly requestsTotal: client.Counter<string>;
    public readonly toolCallsTotal: client.Counter<string>;
    public readonly retriesTotal: client.Counter<string>;
    public readonly errorsTotal: client.Counter<string>;
    public readonly tokensTotal: client.Counter<string>;

    // Histograms
    public readonly requestDuration: client.Histogram<string>;
    public readonly toolDuration: client.Histogram<string>;
    public readonly llmDuration: client.Histogram<string>;

    // Gauges
    public readonly activeRequests: client.Gauge<string>;
    public readonly estimatedCost: client.Gauge<string>;

    constructor(private configService: ConfigService) {
        // Enable default metrics
        client.collectDefaultMetrics({ prefix: 'resilient_' });

        // Request counter
        this.requestsTotal = new client.Counter({
            name: 'resilient_requests_total',
            help: 'Total number of agent requests',
            labelNames: ['status', 'task_type'],
        });

        // Tool calls counter
        this.toolCallsTotal = new client.Counter({
            name: 'resilient_tool_calls_total',
            help: 'Total number of tool calls',
            labelNames: ['tool_name', 'status'],
        });

        // Retries counter
        this.retriesTotal = new client.Counter({
            name: 'resilient_retries_total',
            help: 'Total number of retries',
            labelNames: ['error_type', 'action'],
        });

        // Errors counter
        this.errorsTotal = new client.Counter({
            name: 'resilient_errors_total',
            help: 'Total number of errors',
            labelNames: ['error_type', 'component'],
        });

        // Tokens counter
        this.tokensTotal = new client.Counter({
            name: 'resilient_tokens_total',
            help: 'Total tokens used',
            labelNames: ['provider', 'model', 'type'],
        });

        // Request duration histogram
        this.requestDuration = new client.Histogram({
            name: 'resilient_request_duration_seconds',
            help: 'Request duration in seconds',
            labelNames: ['status'],
            buckets: [0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
        });

        // Tool duration histogram
        this.toolDuration = new client.Histogram({
            name: 'resilient_tool_duration_seconds',
            help: 'Tool execution duration in seconds',
            labelNames: ['tool_name'],
            buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 5],
        });

        // LLM duration histogram
        this.llmDuration = new client.Histogram({
            name: 'resilient_llm_duration_seconds',
            help: 'LLM call duration in seconds',
            labelNames: ['provider', 'model'],
            buckets: [0.5, 1, 2, 5, 10, 20, 30],
        });

        // Active requests gauge
        this.activeRequests = new client.Gauge({
            name: 'resilient_active_requests',
            help: 'Number of currently active requests',
        });

        // Cost gauge
        this.estimatedCost = new client.Gauge({
            name: 'resilient_estimated_cost_dollars',
            help: 'Estimated cost in dollars',
            labelNames: ['provider'],
        });
    }

    async startMetricsServer(): Promise<void> {
        const port = this.configService.get<number>('METRICS_PORT', 9090);
        const enabled = this.configService.get<string>('ENABLE_METRICS', 'true') === 'true';

        if (!enabled) {
            this.logger.log('Metrics server disabled');
            return;
        }

        this.metricsServer = http.createServer(async (req, res) => {
            if (req.url === '/metrics') {
                res.setHeader('Content-Type', client.register.contentType);
                res.end(await client.register.metrics());
            } else if (req.url === '/health') {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ status: 'ok' }));
            } else {
                res.statusCode = 404;
                res.end('Not found');
            }
        });

        await new Promise<void>((resolve) => {
            this.metricsServer!.listen(port, () => {
                this.logger.log(`Metrics server listening on port ${port}`);
                resolve();
            });
        });
    }

    recordRequest(status: 'success' | 'failed', taskType: string, duration: number) {
        this.requestsTotal.inc({ status, task_type: taskType });
        this.requestDuration.observe({ status }, duration / 1000);
    }

    recordToolCall(toolName: string, status: 'success' | 'failed', duration: number) {
        this.toolCallsTotal.inc({ tool_name: toolName, status });
        this.toolDuration.observe({ tool_name: toolName }, duration / 1000);
    }

    recordLlmCall(provider: string, model: string, duration: number, tokens: {
        prompt: number;
        completion: number;
    }) {
        this.llmDuration.observe({ provider, model }, duration / 1000);
        this.tokensTotal.inc({ provider, model, type: 'prompt' }, tokens.prompt);
        this.tokensTotal.inc({ provider, model, type: 'completion' }, tokens.completion);
    }

    recordRetry(errorType: string, action: 'retry' | 'replan') {
        this.retriesTotal.inc({ error_type: errorType, action });
    }

    recordError(errorType: string, component: string) {
        this.errorsTotal.inc({ error_type: errorType, component });
    }

    incrementActiveRequests() {
        this.activeRequests.inc();
    }

    decrementActiveRequests() {
        this.activeRequests.dec();
    }

    async getMetrics(): Promise<string> {
        return client.register.metrics();
    }

    async getMetricsJson(): Promise<client.MetricObjectWithValues<client.MetricValue<string>>[]> {
        return client.register.getMetricsAsJSON();
    }
}

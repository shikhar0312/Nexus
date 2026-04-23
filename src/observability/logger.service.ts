import { Injectable, LoggerService as NestLoggerService, Scope } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface LogContext {
    taskId?: string;
    component?: string;
    [key: string]: unknown;
}

@Injectable({ scope: Scope.TRANSIENT })
export class LoggerService implements NestLoggerService {
    private context: string = 'App';
    private logLevel: string;

    private readonly levels: Record<string, number> = {
        error: 0,
        warn: 1,
        log: 2,
        debug: 3,
        verbose: 4,
    };

    constructor(private configService: ConfigService) {
        this.logLevel = this.configService.get('LOG_LEVEL', 'debug');
    }

    setContext(context: string) {
        this.context = context;
    }

    private shouldLog(level: string): boolean {
        return this.levels[level] <= this.levels[this.logLevel];
    }

    log(message: string, context?: LogContext | string) {
        if (!this.shouldLog('log')) return;
        this.output('LOG', message, context);
    }

    error(message: string, trace?: string, context?: LogContext | string) {
        if (!this.shouldLog('error')) return;
        this.output('ERROR', message, context, trace);
    }

    warn(message: string, context?: LogContext | string) {
        if (!this.shouldLog('warn')) return;
        this.output('WARN', message, context);
    }

    debug(message: string, context?: LogContext | string) {
        if (!this.shouldLog('debug')) return;
        this.output('DEBUG', message, context);
    }

    verbose(message: string, context?: LogContext | string) {
        if (!this.shouldLog('verbose')) return;
        this.output('VERBOSE', message, context);
    }

    private output(level: string, message: string, context?: LogContext | string, trace?: string) {
        const timestamp = new Date().toISOString();
        const ctx = typeof context === 'string' ? context : this.context;
        const extra = typeof context === 'object' ? context : {};

        const logEntry = {
            timestamp,
            level,
            context: ctx,
            message,
            ...extra,
            ...(trace && { trace }),
        };

        const formatted = JSON.stringify(logEntry);

        switch (level) {
            case 'ERROR':
                console.error(formatted);
                break;
            case 'WARN':
                console.warn(formatted);
                break;
            case 'DEBUG':
            case 'VERBOSE':
                console.debug(formatted);
                break;
            default:
                console.log(formatted);
        }
    }

    // Create a child logger with additional context
    child(context: LogContext): LoggerService {
        const child = new LoggerService(this.configService);
        child.setContext(context.component || this.context);
        return child;
    }
}

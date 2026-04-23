import { Injectable, Inject } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService {
    constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) { }

    async ping(): Promise<boolean> {
        try {
            const result = await this.redis.ping();
            return result === 'PONG';
        } catch {
            return false;
        }
    }

    async get<T>(key: string): Promise<T | null> {
        const value = await this.redis.get(key);
        if (!value) return null;
        try {
            return JSON.parse(value) as T;
        } catch {
            return value as T;
        }
    }

    async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
        const serialized = typeof value === 'string' ? value : JSON.stringify(value);
        if (ttlSeconds) {
            await this.redis.setex(key, ttlSeconds, serialized);
        } else {
            await this.redis.set(key, serialized);
        }
    }

    async del(key: string): Promise<void> {
        await this.redis.del(key);
    }

    async exists(key: string): Promise<boolean> {
        const result = await this.redis.exists(key);
        return result === 1;
    }

    async incr(key: string): Promise<number> {
        return this.redis.incr(key);
    }

    async expire(key: string, seconds: number): Promise<void> {
        await this.redis.expire(key, seconds);
    }

    async hset(key: string, field: string, value: unknown): Promise<void> {
        const serialized = typeof value === 'string' ? value : JSON.stringify(value);
        await this.redis.hset(key, field, serialized);
    }

    async hget<T>(key: string, field: string): Promise<T | null> {
        const value = await this.redis.hget(key, field);
        if (!value) return null;
        try {
            return JSON.parse(value) as T;
        } catch {
            return value as T;
        }
    }

    async hgetall<T>(key: string): Promise<Record<string, T>> {
        const result = await this.redis.hgetall(key);
        const parsed: Record<string, T> = {};
        for (const [k, v] of Object.entries(result)) {
            try {
                parsed[k] = JSON.parse(v) as T;
            } catch {
                parsed[k] = v as T;
            }
        }
        return parsed;
    }

    async lpush(key: string, ...values: unknown[]): Promise<void> {
        const serialized = values.map((v) =>
            typeof v === 'string' ? v : JSON.stringify(v),
        );
        await this.redis.lpush(key, ...serialized);
    }

    async lrange<T>(key: string, start: number, stop: number): Promise<T[]> {
        const values = await this.redis.lrange(key, start, stop);
        return values.map((v) => {
            try {
                return JSON.parse(v) as T;
            } catch {
                return v as T;
            }
        });
    }

    async keys(pattern: string): Promise<string[]> {
        return this.redis.keys(pattern);
    }
}

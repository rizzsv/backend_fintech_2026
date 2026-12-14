import IORedis from "ioredis";
import { Redis as UpstashRedis } from "@upstash/redis";
import { env } from "./env";
import { logger } from "../logger/logger";

/**
 * The Redis surface this application actually uses. Every consumer under
 * `src/` is written against these methods and nothing else, so this is the
 * contract both strategies have to honour.
 */
export interface RedisClient {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, ...args: (string | number)[]): Promise<string | null>;
    setex(key: string, seconds: number, value: string): Promise<string>;
    del(...keys: string[]): Promise<number>;
    exists(key: string): Promise<number>;
    incr(key: string): Promise<number>;
    expire(key: string, seconds: number): Promise<number>;
    keys(pattern: string): Promise<string[]>;
    ping(): Promise<string>;
    /**
     * Compare-and-delete: removes `key` only while it still holds `value`, in a
     * single round trip. A plain GET-then-DEL lets two holders race and delete
     * each other's lock, so this is the only safe way to release one.
     */
    releaseIfValueMatches(key: string, value: string): Promise<boolean>;
    quit(): Promise<void>;
    disconnect(): Promise<void>;
}

/**
 * Upstash REST transport, for deployments that cannot hold a TCP connection
 * (serverless). Two behaviours differ from ioredis and are normalised here,
 * because every consumer below depends on the ioredis semantics:
 *
 * - Upstash auto-deserialises JSON, while the callers store JSON text and parse
 *   it themselves. Values are re-stringified so `get` always answers with a
 *   string.
 * - `del` answers with an array when handed several keys; the contract promises
 *   a single count.
 */
class UpstashAdapter implements RedisClient {
    private client: UpstashRedis;

    constructor(url: string, token: string) {
        this.client = new UpstashRedis({ url, token });
    }

    async get(key: string): Promise<string | null> {
        const result = await this.client.get<unknown>(key);

        if (result === null || result === undefined) {
            return null;
        }

        return typeof result === "string" ? result : JSON.stringify(result);
    }

    async set(key: string, value: string, ...args: (string | number)[]): Promise<string | null> {
        let ex: number | undefined;
        let nx = false;

        // Accept the ioredis argument shape: "EX", seconds, "NX".
        for (let i = 0; i < args.length; i++) {
            const arg = args[i];
            if (typeof arg === "string" && arg.toUpperCase() === "EX") {
                ex = Number(args[i + 1]);
                i++;
            } else if (typeof arg === "string" && arg.toUpperCase() === "NX") {
                nx = true;
            }
        }

        if (ex !== undefined && nx) {
            await this.client.set(key, value, { ex, nx: true });
        } else if (ex !== undefined) {
            await this.client.set(key, value, { ex });
        } else if (nx) {
            await this.client.set(key, value, { nx: true });
        } else {
            await this.client.set(key, value);
        }

        // Upstash reports the conditional-set outcome as "OK" or null; the
        // lock and deduplication callers compare against exactly those.
        return nx ? (await this.client.get(key)) === value ? "OK" : null : "OK";
    }

    async setex(key: string, seconds: number, value: string): Promise<string> {
        await this.client.setex(key, seconds, value);
        return "OK";
    }

    async del(...keys: string[]): Promise<number> {
        if (keys.length === 0) return 0;

        const result = await this.client.del(...(keys as [string, ...string[]]));

        return Array.isArray(result) ? result.reduce((sum, count) => sum + count, 0) : result;
    }

    async exists(key: string): Promise<number> {
        return await this.client.exists(key);
    }

    async incr(key: string): Promise<number> {
        return await this.client.incr(key);
    }

    async expire(key: string, seconds: number): Promise<number> {
        return await this.client.expire(key, seconds);
    }

    async keys(pattern: string): Promise<string[]> {
        return await this.client.keys(pattern);
    }

    async ping(): Promise<string> {
        return await this.client.ping();
    }

    /**
     * Evaluated by Upstash's own Lua endpoint, so this stays one atomic round
     * trip exactly like the ioredis path.
     */
    async releaseIfValueMatches(key: string, value: string): Promise<boolean> {
        const result = await this.client.eval(
            `if redis.call("GET", KEYS[1]) == ARGV[1] then
                return redis.call("DEL", KEYS[1])
            end
            return 0`,
            [key],
            [value]
        );

        return Number(result) === 1;
    }

    async quit(): Promise<void> {
        // REST client holds no persistent connection.
    }

    async disconnect(): Promise<void> {
        // REST client holds no persistent connection.
    }
}

/**
 * TCP transport. ioredis already speaks the command set and argument shapes the
 * consumers were written against, so it is used directly rather than imitated.
 */
class IoRedisAdapter implements RedisClient {
    constructor(private client: IORedis) {}

    async get(key: string): Promise<string | null> {
        return await this.client.get(key);
    }

    async set(key: string, value: string, ...args: (string | number)[]): Promise<string | null> {
        // The variadic overload is typed per-literal in ioredis; the callers
        // pass the documented "EX"/ttl/"NX" shape verbatim.
        return await (this.client.set as (...a: unknown[]) => Promise<string | null>)(
            key,
            value,
            ...args
        );
    }

    async setex(key: string, seconds: number, value: string): Promise<string> {
        return await this.client.setex(key, seconds, value);
    }

    async del(...keys: string[]): Promise<number> {
        if (keys.length === 0) return 0;
        return await this.client.del(...keys);
    }

    async exists(key: string): Promise<number> {
        return await this.client.exists(key);
    }

    async incr(key: string): Promise<number> {
        return await this.client.incr(key);
    }

    async expire(key: string, seconds: number): Promise<number> {
        return await this.client.expire(key, seconds);
    }

    async keys(pattern: string): Promise<string[]> {
        return await this.client.keys(pattern);
    }

    async ping(): Promise<string> {
        return await this.client.ping();
    }

    async releaseIfValueMatches(key: string, value: string): Promise<boolean> {
        const result = await this.client.eval(
            `if redis.call("GET", KEYS[1]) == ARGV[1] then
                return redis.call("DEL", KEYS[1])
            end
            return 0`,
            1,
            key,
            value
        );

        return Number(result) === 1;
    }

    async quit(): Promise<void> {
        await this.client.quit();
    }

    async disconnect(): Promise<void> {
        this.client.disconnect();
    }
}

/**
 * Selection order is the documented contract: REST first, then TCP, then a hard
 * throw. There is deliberately no localhost fallback - connecting to an
 * unintended Redis is worse than refusing to start.
 */
export function selectRedisStrategy(source: {
    UPSTASH_REDIS_REST_URL?: string | undefined;
    UPSTASH_REDIS_REST_TOKEN?: string | undefined;
    REDIS_URL?: string | undefined;
    REDIS_HOST?: string | undefined;
}): "upstash-rest" | "tcp-url" | "tcp-host" | null {
    if (source.UPSTASH_REDIS_REST_URL && source.UPSTASH_REDIS_REST_TOKEN) return "upstash-rest";
    if (source.REDIS_URL) return "tcp-url";
    if (source.REDIS_HOST) return "tcp-host";
    return null;
}

function createClient(): { client: RedisClient; strategy: string } {
    const strategy = selectRedisStrategy(env);

    switch (strategy) {
        case "upstash-rest":
            return {
                client: new UpstashAdapter(
                    env.UPSTASH_REDIS_REST_URL as string,
                    env.UPSTASH_REDIS_REST_TOKEN as string
                ),
                strategy,
            };
        case "tcp-url":
            return { client: new IoRedisAdapter(new IORedis(env.REDIS_URL as string)), strategy };
        case "tcp-host":
            return {
                client: new IoRedisAdapter(
                    new IORedis({
                        host: env.REDIS_HOST,
                        port: Number(env.REDIS_PORT),
                        password: env.REDIS_PASSWORD || undefined,
                    })
                ),
                strategy,
            };
        default:
            throw new Error(
                "No Redis strategy configured. Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, " +
                    "or REDIS_URL, or REDIS_HOST."
            );
    }
}

const { client, strategy } = createClient();

logger.info(`Redis client initialized (${strategy})`);

export const redis = client;

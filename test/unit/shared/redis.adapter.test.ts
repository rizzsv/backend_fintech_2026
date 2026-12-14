import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Redis contract both transports must honour. The Upstash path is the one
 * that historically drifted (`del` returning an array, `get` returning objects),
 * so each divergence is pinned here rather than discovered in production.
 */
const upstash = {
    get: vi.fn(),
    set: vi.fn(),
    setex: vi.fn(),
    del: vi.fn(),
    exists: vi.fn(),
    incr: vi.fn(),
    expire: vi.fn(),
    keys: vi.fn(),
    ping: vi.fn(),
    eval: vi.fn(),
};

const ioredis = {
    get: vi.fn(),
    set: vi.fn(),
    setex: vi.fn(),
    del: vi.fn(),
    exists: vi.fn(),
    incr: vi.fn(),
    expire: vi.fn(),
    keys: vi.fn(),
    ping: vi.fn(),
    eval: vi.fn(),
};

vi.mock("@upstash/redis", () => ({
    Redis: class {
        constructor() {
            Object.assign(this, upstash);
        }
    },
}));

vi.mock("ioredis", () => ({
    default: class {
        constructor() {
            Object.assign(this, ioredis);
        }
    },
}));

const envState = {
    UPSTASH_REDIS_REST_URL: "https://example.upstash.io" as string | undefined,
    UPSTASH_REDIS_REST_TOKEN: "token" as string | undefined,
    REDIS_URL: undefined as string | undefined,
    REDIS_HOST: undefined as string | undefined,
    REDIS_PORT: undefined as string | undefined,
    REDIS_PASSWORD: undefined as string | undefined,
};

vi.mock("../../../src/shared/config/env", () => ({ env: envState }));

const load = async () => {
    vi.resetModules();
    return await import("../../../src/shared/config/redis");
};

describe("Upstash adapter contract", () => {
    beforeEach(() => {
        Object.values(upstash).forEach((fn) => fn.mockReset());
        envState.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
        envState.UPSTASH_REDIS_REST_TOKEN = "token";
        envState.REDIS_HOST = undefined;
        envState.REDIS_URL = undefined;
    });

    it("collapses a multi-key DEL answer into a single count", async () => {
        // Upstash answers with an array for several keys; every caller expects
        // a number, and the previous wrapper returned the raw array.
        upstash.del.mockResolvedValue([1, 0, 1]);

        const { redis } = await load();

        expect(await redis.del("a", "b", "c")).toBe(2);
    });

    it("returns the stored string even when Upstash auto-deserialises it", async () => {
        upstash.get.mockResolvedValue({ ok: true });

        const { redis } = await load();

        // Callers JSON.parse the result, so it has to arrive as text.
        expect(await redis.get("k")).toBe('{"ok":true}');
    });

    it("returns null for a missing key", async () => {
        upstash.get.mockResolvedValue(null);

        const { redis } = await load();

        expect(await redis.get("k")).toBeNull();
    });

    it("reports NX contention as null, matching ioredis", async () => {
        upstash.set.mockResolvedValue("OK");
        upstash.get.mockResolvedValue("other-holder");

        const { redis } = await load();

        expect(await redis.set("lock", "mine", "EX", 10, "NX")).toBeNull();
    });

    it("reports a successful NX claim as OK", async () => {
        upstash.set.mockResolvedValue("OK");
        upstash.get.mockResolvedValue("mine");

        const { redis } = await load();

        expect(await redis.set("lock", "mine", "EX", 10, "NX")).toBe("OK");
    });

    it("passes ttl through to the Upstash set options", async () => {
        upstash.set.mockResolvedValue("OK");

        const { redis } = await load();
        await redis.set("k", "v", "EX", 45);

        expect(upstash.set).toHaveBeenCalledWith("k", "v", { ex: 45 });
    });

    it("releases a lock only when the token matches", async () => {
        upstash.eval.mockResolvedValue(1);

        const { redis } = await load();

        expect(await redis.releaseIfValueMatches("lock", "t")).toBe(true);
        expect(upstash.eval).toHaveBeenCalledTimes(1);
    });

    it("treats a zero from the compare-and-delete script as not released", async () => {
        upstash.eval.mockResolvedValue(0);

        const { redis } = await load();

        expect(await redis.releaseIfValueMatches("lock", "stale")).toBe(false);
    });
});

describe("ioredis adapter contract", () => {
    beforeEach(() => {
        Object.values(ioredis).forEach((fn) => fn.mockReset());
        envState.UPSTASH_REDIS_REST_URL = undefined;
        envState.UPSTASH_REDIS_REST_TOKEN = undefined;
        envState.REDIS_HOST = "localhost";
        envState.REDIS_PORT = "6379";
    });

    it("forwards the ioredis argument shape untouched", async () => {
        ioredis.set.mockResolvedValue("OK");

        const { redis } = await load();
        await redis.set("lock", "token", "EX", 30, "NX");

        expect(ioredis.set).toHaveBeenCalledWith("lock", "token", "EX", 30, "NX");
    });

    it("issues the compare-and-delete as a single EVAL", async () => {
        ioredis.eval.mockResolvedValue(1);

        const { redis } = await load();
        await redis.releaseIfValueMatches("lock", "token");

        expect(ioredis.eval).toHaveBeenCalledTimes(1);
        const [script, numKeys, key, value] = ioredis.eval.mock.calls[0];
        expect(String(script)).toContain("redis.call");
        expect(numKeys).toBe(1);
        expect(key).toBe("lock");
        expect(value).toBe("token");
    });

    it("returns false when the lock no longer holds the token", async () => {
        ioredis.eval.mockResolvedValue(0);

        const { redis } = await load();

        expect(await redis.releaseIfValueMatches("lock", "stale")).toBe(false);
    });
});

describe("strategy selection at import", () => {
    it("throws instead of silently defaulting when nothing is configured", async () => {
        envState.UPSTASH_REDIS_REST_URL = undefined;
        envState.UPSTASH_REDIS_REST_TOKEN = undefined;
        envState.REDIS_HOST = undefined;
        envState.REDIS_URL = undefined;

        await expect(load()).rejects.toThrow(/No Redis strategy configured/);
    });
});

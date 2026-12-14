import { describe, expect, it } from "vitest";

import { selectRedisStrategy } from "../../../src/shared/config/redis";

/**
 * Strategy selection is the one decision that must never silently change: the
 * wrong branch connects the app to an unintended Redis, or none at all.
 */
describe("selectRedisStrategy", () => {
    it("prefers Upstash REST when both vars are present", () => {
        expect(
            selectRedisStrategy({
                UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
                UPSTASH_REDIS_REST_TOKEN: "token",
                REDIS_HOST: "localhost",
            })
        ).toBe("upstash-rest");
    });

    it("rejects a half-configured Upstash pair", () => {
        expect(selectRedisStrategy({ UPSTASH_REDIS_REST_URL: "https://example.upstash.io" })).not.toBe(
            "upstash-rest"
        );
        expect(selectRedisStrategy({ UPSTASH_REDIS_REST_TOKEN: "token" })).not.toBe("upstash-rest");
    });

    it("selects TCP by URL before discrete host", () => {
        expect(
            selectRedisStrategy({ REDIS_URL: "redis://localhost:6379", REDIS_HOST: "localhost" })
        ).toBe("tcp-url");
    });

    it("selects TCP by host when only discrete values exist", () => {
        expect(selectRedisStrategy({ REDIS_HOST: "localhost" })).toBe("tcp-host");
    });

    it("returns null when nothing is configured, never a localhost default", () => {
        expect(selectRedisStrategy({})).toBeNull();
        expect(selectRedisStrategy({ REDIS_PORT: "6379" })).toBeNull();
    });
});

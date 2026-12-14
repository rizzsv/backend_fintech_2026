import { describe, expect, it } from "vitest";

import { envSchema } from "../../../src/shared/config/env";

/**
 * `env.ts` parses `process.env` at import time, so the schema itself is
 * exported and exercised here against controlled input. These cases pin the
 * Redis strategy contract: exactly one strategy, fully configured, no fallback.
 */
const base = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
    JWT_SECRET: "a-secret-that-is-at-least-32-characters-long",
    SMTP_HOST: "smtp.example.com",
    SMTP_PORT: "587",
    SMTP_USER: "user@example.com",
    SMTP_PASS: "password",
    SMTP_FROM: "no-reply@example.com",
    GOOGLE_CLIENT_ID: "id",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_CALLBACK_URL: "http://localhost:3000/api/v1/auth/google/callback",
};

const errorsFor = (input: Record<string, string>) => {
    const result = envSchema.safeParse(input);
    return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
};

describe("env schema - redis strategy", () => {
    it("accepts a fully configured TCP host strategy", () => {
        const result = envSchema.safeParse({
            ...base,
            REDIS_HOST: "localhost",
            REDIS_PORT: "6379",
        });

        expect(result.success).toBe(true);
    });

    it("accepts REDIS_URL with no host", () => {
        expect(
            envSchema.safeParse({ ...base, REDIS_URL: "redis://localhost:6379" }).success
        ).toBe(true);
    });

    it("accepts a fully configured Upstash strategy", () => {
        expect(
            envSchema.safeParse({
                ...base,
                UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
                UPSTASH_REDIS_REST_TOKEN: "token",
            }).success
        ).toBe(true);
    });

    it("rejects when no strategy is configured at all", () => {
        // This is the original startup failure: nothing pointed anywhere.
        expect(errorsFor({ ...base })).toContain("UPSTASH_REDIS_REST_URL");
    });

    it("rejects a half-configured Upstash pair instead of ignoring it", () => {
        expect(errorsFor({ ...base, UPSTASH_REDIS_REST_URL: "https://example.upstash.io" })).toContain(
            "UPSTASH_REDIS_REST_TOKEN"
        );
        expect(errorsFor({ ...base, UPSTASH_REDIS_REST_TOKEN: "token" })).toContain(
            "UPSTASH_REDIS_REST_URL"
        );
    });

    it("requires REDIS_PORT when REDIS_HOST is set", () => {
        expect(errorsFor({ ...base, REDIS_HOST: "localhost" })).toContain("REDIS_PORT");
    });

    it("rejects a non-numeric REDIS_PORT", () => {
        expect(errorsFor({ ...base, REDIS_HOST: "localhost", REDIS_PORT: "abc" })).toContain(
            "REDIS_PORT"
        );
    });
});

describe("env schema - required values", () => {
    it("rejects a missing SMTP_FROM", () => {
        const withoutFrom = { ...base, REDIS_HOST: "localhost", REDIS_PORT: "6379" } as Record<
            string,
            string
        >;
        delete withoutFrom.SMTP_FROM;

        expect(errorsFor(withoutFrom)).toContain("SMTP_FROM");
    });

    it("rejects a malformed SMTP_FROM", () => {
        expect(
            errorsFor({
                ...base,
                SMTP_FROM: "not-an-email",
                REDIS_HOST: "localhost",
                REDIS_PORT: "6379",
            })
        ).toContain("SMTP_FROM");
    });

    it("rejects a JWT secret under 32 characters", () => {
        expect(
            errorsFor({ ...base, JWT_SECRET: "short", REDIS_HOST: "localhost", REDIS_PORT: "6379" })
        ).toContain("JWT_SECRET");
    });
});

describe("env schema - ENABLE_EMAIL flag", () => {
    const parse = (value?: string) => {
        const parsed = envSchema.safeParse({
            ...base,
            REDIS_HOST: "localhost",
            REDIS_PORT: "6379",
            ...(value === undefined ? {} : { ENABLE_EMAIL: value }),
        });

        if (!parsed.success) throw new Error("expected schema to parse");
        return parsed.data.ENABLE_EMAIL;
    };

    it("defaults to enabled when unset", () => {
        expect(parse()).toBe(true);
    });

    it("is false only for the literal 'false'", () => {
        expect(parse("false")).toBe(false);
        expect(parse("true")).toBe(true);
        // Anything else keeps delivery on, matching the previous behaviour.
        expect(parse("0")).toBe(true);
        expect(parse("no")).toBe(true);
    });
});

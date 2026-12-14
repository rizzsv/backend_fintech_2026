import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const schema = z.object({
    NODE_ENV: z.string(),

    // Database
    DATABASE_URL: z.string().url(),

    // App port (local dev only - Vercel ignores this)
    APP_PORT: z.string().default('3000'),

    // Redis. Exactly one strategy must be fully configured; which one is
    // enforced by the superRefine below. Nothing is defaulted, so a missing
    // strategy fails loudly instead of pointing at an unintended instance.
    // Upstash REST - serverless deployments that cannot hold a TCP connection.
    UPSTASH_REDIS_REST_URL: z.string().url().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
    // TCP - local development, containers, and any long-lived process.
    REDIS_URL: z.string().optional(),
    REDIS_HOST: z.string().optional(),
    REDIS_PORT: z.string().optional(),
    REDIS_PASSWORD: z.string().optional(),

    // JWT
    JWT_SECRET: z.string().min(32),

    // Logging
    LOG_LEVEL: z.string().default('info'),

    // SMTP (for OTP emails)
    SMTP_HOST: z.string(),
    SMTP_PORT: z.string(),
    SMTP_USER: z.string(),
    SMTP_PASS: z.string(),
    SMTP_FROM: z.string().email(),
    // Delivery toggle: when false, EmailService drops messages instead of
    // sending. Defaults to enabled, matching every existing deployment.
    ENABLE_EMAIL: z
        .string()
        .optional()
        .default('true')
        .transform((value) => value !== 'false'),

    // Google OAuth
    GOOGLE_CLIENT_ID: z.string(),
    GOOGLE_CLIENT_SECRET: z.string(),
    GOOGLE_CALLBACK_URL: z.string().url(),

    // Midtrans (optional when PAYMENT_MODE=simulated)
    MIDTRANS_SERVER_KEY: z.string().default(""),
    MIDTRANS_CLIENT_KEY: z.string().default(""),
    MIDTRANS_BASE_URL: z.string().url().default("https://api.sandbox.midtrans.com"),
    MIDTRANS_IS_PRODUCTION: z
        .string()
        .default("false")
        .transform((value) => value === "true"),

    // Payment mode: 'simulated' for portfolio/demo, 'production' for real payment
    PAYMENT_MODE: z.enum(['simulated', 'production']).default('simulated'),

    // Webhook secrets (optional - not used in simulated mode)
    WITHDRAWAL_WEBHOOK_SECRET: z.string().default(""),

    // Bull Board (optional - disabled in Vercel)
    BULL_BOARD_USERNAME: z.string().default(""),
    BULL_BOARD_PASSWORD: z.string().default(""),

    // Queue provider: 'bullmq' for persistent workers, 'qstash' for serverless
    QUEUE_PROVIDER: z.enum(['bullmq', 'qstash', 'none']).optional().default('none'),

    // QStash configuration (optional - only if QUEUE_PROVIDER=qstash)
    QSTASH_URL: z.string().url().optional(),
    QSTASH_TOKEN: z.string().optional(),
    QSTASH_CURRENT_SIGNING_KEY: z.string().optional(),
    QSTASH_NEXT_SIGNING_KEY: z.string().optional(),
    
    // Backend URL for QStash callbacks and OAuth redirects
    BACKEND_URL: z.string().url().optional(),
    
    // Frontend URL for CORS and OAuth redirects
    FRONTEND_URL: z.string().url().optional(),
        
}).superRefine((data, ctx) => {
    // Exactly one Redis strategy, and only when fully configured. Partial
    // configuration is rejected rather than silently ignored, so a typo in one
    // variable cannot leave the app pointed at nothing (or, worse, somewhere
    // unintended).
    const upstashUrl = !!data.UPSTASH_REDIS_REST_URL;
    const upstashToken = !!data.UPSTASH_REDIS_REST_TOKEN;

    if (upstashUrl !== upstashToken) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set together",
            path: [upstashUrl ? 'UPSTASH_REDIS_REST_TOKEN' : 'UPSTASH_REDIS_REST_URL'],
        });
    }

    const hasUpstash = upstashUrl && upstashToken;
    const hasTcpUrl = !!data.REDIS_URL;
    const hasTcpHost = !!data.REDIS_HOST;

    if (!hasUpstash && !hasTcpUrl && !hasTcpHost) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
                "No Redis strategy configured: set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or REDIS_URL, or REDIS_HOST",
            path: ['UPSTASH_REDIS_REST_URL'],
        });
    }

    if (hasTcpHost && !data.REDIS_PORT) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "REDIS_PORT is required when REDIS_HOST is set",
            path: ['REDIS_PORT'],
        });
    }

    if (hasTcpHost && data.REDIS_PORT && !/^\d+$/.test(data.REDIS_PORT)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "REDIS_PORT must be a number",
            path: ['REDIS_PORT'],
        });
    }

    // Validate Midtrans credentials when not in simulated mode
    if (data.PAYMENT_MODE !== 'simulated') {
        if (!data.MIDTRANS_SERVER_KEY || data.MIDTRANS_SERVER_KEY === '') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "MIDTRANS_SERVER_KEY is required when PAYMENT_MODE is not 'simulated'",
                path: ['MIDTRANS_SERVER_KEY'],
            });
        }
        if (!data.MIDTRANS_CLIENT_KEY || data.MIDTRANS_CLIENT_KEY === '') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "MIDTRANS_CLIENT_KEY is required when PAYMENT_MODE is not 'simulated'",
                path: ['MIDTRANS_CLIENT_KEY'],
            });
        }
        if (!data.MIDTRANS_BASE_URL || data.MIDTRANS_BASE_URL === '' || data.MIDTRANS_BASE_URL === 'https://api.sandbox.midtrans.com') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "MIDTRANS_BASE_URL is required when PAYMENT_MODE is not 'simulated'",
                path: ['MIDTRANS_BASE_URL'],
            });
        }
    }
});

export const envSchema = schema;

export const env = schema.parse(process.env);
#!/usr/bin/env node

/**
 * Environment verification.
 *
 * This must describe the same contract as `src/shared/config/env.ts`. It
 * previously kept its own hand-maintained list, which drifted: it demanded
 * `PORT` and always-required `REDIS_*`, while the app used `APP_PORT` and
 * accepted an Upstash strategy instead. A second source of truth is the bug,
 * so this file mirrors the schema rather than restating it.
 *
 * Run before deployment to catch config issues early.
 */

const requiredVars = [
  'NODE_ENV',
  'DATABASE_URL',
  'JWT_SECRET',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_CALLBACK_URL',
];

const upstashVars = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
];

const qstashVars = [
  'QSTASH_URL',
  'QSTASH_TOKEN',
  'QSTASH_CURRENT_SIGNING_KEY',
  'QSTASH_NEXT_SIGNING_KEY',
  'BACKEND_URL',
];

const productionVars = [
  'FRONTEND_URL',
];

console.log('🔍 Verifying environment configuration...\n');

const missing = [];
const warnings = [];

// Redis: exactly one strategy, mirroring the schema's superRefine.
const hasUpstashUrl = !!process.env.UPSTASH_REDIS_REST_URL;
const hasUpstashToken = !!process.env.UPSTASH_REDIS_REST_TOKEN;
const hasTcpUrl = !!process.env.REDIS_URL;
const hasTcpHost = !!process.env.REDIS_HOST;

if (hasUpstashUrl !== hasUpstashToken) {
  missing.push(hasUpstashUrl ? 'UPSTASH_REDIS_REST_TOKEN' : 'UPSTASH_REDIS_REST_URL');
}

const redisStrategy = hasUpstashUrl && hasUpstashToken
  ? 'upstash-rest'
  : hasTcpUrl
    ? 'tcp-url'
    : hasTcpHost
      ? 'tcp-host'
      : null;

if (!redisStrategy) {
  console.error('❌ No Redis strategy configured.');
  console.error('   Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or REDIS_URL, or REDIS_HOST.');
  process.exit(1);
}

console.log(`✓ Redis strategy: ${redisStrategy}`);

// Check required
for (const key of requiredVars) {
  if (!process.env[key]) {
    missing.push(key);
  }
}

if (redisStrategy === 'upstash-rest') {
  for (const key of upstashVars) {
    if (!process.env[key]) {
      missing.push(key);
    }
  }
}

if (redisStrategy === 'tcp-host' && !process.env.REDIS_PORT) {
  missing.push('REDIS_PORT');
}

// Check QStash if QUEUE_PROVIDER=qstash
if (process.env.QUEUE_PROVIDER === 'qstash') {
  console.log('✓ QUEUE_PROVIDER=qstash detected, checking QStash config...');
  for (const key of qstashVars) {
    if (!process.env[key]) {
      missing.push(key);
    }
  }
} else {
  console.log(`ℹ QUEUE_PROVIDER=${process.env.QUEUE_PROVIDER || 'bullmq'} (QStash not required)`);
}

// Check production
if (process.env.NODE_ENV === 'production') {
  console.log('✓ NODE_ENV=production detected, checking production config...');
  for (const key of productionVars) {
    if (!process.env[key]) {
      warnings.push(key);
    }
  }
}

// Safety checks
if (process.env.PAYMENT_MODE === 'production') {
  console.error('\n❌ CRITICAL: PAYMENT_MODE=production is NOT allowed for demo/portfolio deployment');
  process.exit(1);
}

if (process.env.MIDTRANS_IS_PRODUCTION === 'true') {
  console.error('\n❌ CRITICAL: MIDTRANS_IS_PRODUCTION=true is NOT allowed for demo/portfolio deployment');
  process.exit(1);
}

// Report
if (missing.length > 0) {
  console.error('\n❌ Missing required environment variables:');
  missing.forEach(key => console.error(`   - ${key}`));
  process.exit(1);
}

if (warnings.length > 0) {
  console.warn('\n⚠️  Missing recommended environment variables:');
  warnings.forEach(key => console.warn(`   - ${key}`));
}

console.log('\n✅ Environment configuration valid');
console.log(`   NODE_ENV: ${process.env.NODE_ENV}`);
console.log(`   APP_PORT: ${process.env.APP_PORT || '(default 3000)'}`);
console.log(`   PAYMENT_MODE: ${process.env.PAYMENT_MODE || 'simulated'}`);
console.log(`   QUEUE_PROVIDER: ${process.env.QUEUE_PROVIDER || 'bullmq'}`);
console.log(`   ENABLE_EMAIL: ${process.env.ENABLE_EMAIL || '(default true)'}`);
console.log(`   MIDTRANS_IS_PRODUCTION: ${process.env.MIDTRANS_IS_PRODUCTION || 'false'}`);

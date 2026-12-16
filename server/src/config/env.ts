import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { APP_NAME, APP_SUPPORT_EMAIL } from './brand.js';

export { APP_NAME, APP_SUPPORT_EMAIL };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const requiredNonEmpty = (name: string) =>
  z.string().trim().min(1, `Missing required env: ${name}`);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().positive('PORT must be a positive integer'),
  MONGODB_URI: requiredNonEmpty('MONGODB_URI'),
  JWT_SECRET: requiredNonEmpty('JWT_SECRET'),
  JWT_REFRESH_SECRET: requiredNonEmpty('JWT_REFRESH_SECRET'),
  CLIENT_ORIGIN: requiredNonEmpty('CLIENT_ORIGIN'),
  MANDI_API_BASE: z
    .string()
    .trim()
    .optional()
    .default('https://api.data.gov.in'),
  MANDI_API_KEY: z.string().trim().optional().default(''),
  MANDI_RESOURCE_ID: z.string().trim().optional().default(''),
  MANDI_PROXY_URL: z.string().trim().optional().default(''),
  AGMARKNET_API_BASE: z.string().trim().optional().default(''),
  APMC_API_KEY: z.string().optional().default(''),
  APMC_RESOURCE_ID: z
    .string()
    .optional()
    .default('9ef84268-d588-465a-a308-a864a43d0070'),
  MARKET_DAILY_SYNC_BUDGET: z.preprocess(
    (val) => (val === '' || val === undefined ? undefined : val),
    z.coerce.number().int().positive().default(200)
  ),
  WEATHER_API_KEY: z.string().optional().default(''),
  UPLOAD_DRIVER: z
    .enum(['local', 's3', 's3-compatible'])
    .optional()
    .default('local'),
  UPLOAD_DIR: z.string().trim().min(1).optional().default('uploads'),
  UPLOAD_PUBLIC_BASE_URL: z.string().trim().optional().default(''),
  S3_ENDPOINT: z.string().trim().optional().default(''),
  S3_REGION: z.string().trim().optional().default('auto'),
  S3_BUCKET: z.string().trim().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().trim().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().trim().optional().default(''),
  S3_PUBLIC_BASE_URL: z.string().trim().optional().default(''),
  S3_FORCE_PATH_STYLE: z
    .preprocess((val) => {
      if (val === undefined || val === '') return undefined;
      if (typeof val === 'boolean') return val;
      return String(val).trim().toLowerCase() !== 'false';
    }, z.boolean().default(true)),
  JOB_SECRET: z.string().optional().default(''),
  DISABLE_CRON: z.string().optional().default(''),
  WHATSAPP_PROVIDER: z
    .enum(['noop', 'gupshup', 'msg91'])
    .optional()
    .default('noop'),
  WHATSAPP_API_KEY: z.string().trim().optional().default(''),
  WHATSAPP_SENDER: z.string().trim().optional().default(APP_NAME),
  WHATSAPP_TEMPLATE_NAMESPACE: z.string().trim().optional().default(''),
  SEED_ADMIN_PHONE: z.string().optional().default(''),
  SEED_ADMIN_PIN: z.string().optional().default(''),
  ALLOW_DEMO_SEED: z.string().optional().default(''),
  TRUST_PROXY: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.coerce.number().int().nonnegative().default(1)
  ),
  RATE_LIMIT_GLOBAL: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.coerce.number().int().positive().optional()
  ),
  RATE_LIMIT_LOGIN: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.coerce.number().int().positive().optional()
  ),
  RATE_LIMIT_LOGIN_WINDOW_MS: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.coerce.number().int().positive().optional()
  ),
  VAPID_PUBLIC_KEY: z.string().trim().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().trim().optional().default(''),
  VAPID_SUBJECT: z.string().trim().optional().default(`mailto:${APP_SUPPORT_EMAIL}`),
  WEBAUTHN_RP_ID: z.string().trim().optional().default(''),
  ASSISTANT_API_KEY: z.string().trim().optional().default(''),
  ASSISTANT_PROVIDER: z
    .enum(['openai', 'anthropic', 'gemini'])
    .optional()
    .default('openai'),
  ASSISTANT_MODEL: z.string().trim().optional().default(''),
  ASSISTANT_BASE_URL: z.string().trim().optional().default('')
});

function parseEnv() {
  if (process.env.PORT === undefined || process.env.PORT === '') {
    console.error('Missing required env: PORT');
    process.exit(1);
  }

  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = String(issue.path[0] ?? 'UNKNOWN');
      const raw = process.env[key];
      if (raw === undefined || raw.trim() === '') {
        console.error(`Missing required env: ${key}`);
      } else {
        console.error(`Invalid env ${key}: ${issue.message}`);
      }
    }
    process.exit(1);
  }

  const data = result.data;
  const isProduction = data.NODE_ENV === 'production';
  const uploadDriver: 'local' | 's3' =
    data.UPLOAD_DRIVER === 'local' ? 'local' : 's3';
  const disableCron = data.DISABLE_CRON.trim().toLowerCase() === 'true';

  if (isProduction) {
    if (data.ALLOW_DEMO_SEED.trim().toLowerCase() === 'true') {
      console.error('Invalid production env: ALLOW_DEMO_SEED must never be enabled in production');
      process.exit(1);
    }
    if (data.SEED_ADMIN_PIN.trim().length > 0) {
      console.error('Invalid production env: SEED_ADMIN_PIN must never be set in production');
      process.exit(1);
    }
    if (data.JWT_SECRET.startsWith('replace_with_') || data.JWT_SECRET.length < 16) {
      console.error('Invalid production env: JWT_SECRET must be a strong generated secret');
      process.exit(1);
    }
    if (
      data.JWT_REFRESH_SECRET.startsWith('replace_with_') ||
      data.JWT_REFRESH_SECRET.length < 16
    ) {
      console.error('Invalid production env: JWT_REFRESH_SECRET must be a strong generated secret');
      process.exit(1);
    }
  }

  const resolvedRpId =
    data.WEBAUTHN_RP_ID.trim() || (data.NODE_ENV === 'test' ? 'localhost' : '');
  if (!resolvedRpId) {
    console.error(
      'Missing required env: WEBAUTHN_RP_ID (must be the bare deployed hostname, e.g. localhost or your-app.vercel.app)'
    );
    process.exit(1);
  }
  if (
    resolvedRpId.includes('://') ||
    resolvedRpId.includes('/') ||
    resolvedRpId.includes(':')
  ) {
    console.error(
      `Invalid env WEBAUTHN_RP_ID "${resolvedRpId}": must be a bare hostname with no scheme, port, or path`
    );
    process.exit(1);
  }

  if (uploadDriver === 's3') {
    const missingS3: string[] = [];
    if (!data.S3_BUCKET) missingS3.push('S3_BUCKET');
    if (!data.S3_ACCESS_KEY_ID) missingS3.push('S3_ACCESS_KEY_ID');
    if (!data.S3_SECRET_ACCESS_KEY) missingS3.push('S3_SECRET_ACCESS_KEY');
    if (missingS3.length > 0) {
      console.error(`Missing required S3 upload env: ${missingS3.join(', ')}`);
      process.exit(1);
    }
  }

  const trustProxy = data.TRUST_PROXY;
  const rateLimitGlobal = data.RATE_LIMIT_GLOBAL ?? (isProduction ? 300 : 5000);
  const rateLimitLogin = data.RATE_LIMIT_LOGIN ?? 5;
  const rateLimitLoginWindowMs = data.RATE_LIMIT_LOGIN_WINDOW_MS ?? 15 * 60 * 1000;
  const allowedOrigins = data.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (isProduction && (allowedOrigins.length === 0 || allowedOrigins.includes('*'))) {
    console.error(
      'Invalid production env: CLIENT_ORIGIN must explicitly list deployed frontend origin(s), never *'
    );
    process.exit(1);
  }

  if (isProduction) {
    const matchesClientOrigin = allowedOrigins.some((origin) => {
      try {
        return new URL(origin).hostname === resolvedRpId;
      } catch {
        return false;
      }
    });
    if (!matchesClientOrigin) {
      console.error(
        `Invalid production env: WEBAUTHN_RP_ID "${resolvedRpId}" does not match any hostname in CLIENT_ORIGIN (${allowedOrigins.join(', ')})`
      );
      process.exit(1);
    }
  }

  return {
    ...data,
    WEBAUTHN_RP_ID: resolvedRpId,
    UPLOAD_DRIVER: uploadDriver,
    uploadDriver,
    disableCron,
    RATE_LIMIT_GLOBAL: rateLimitGlobal,
    RATE_LIMIT_LOGIN: rateLimitLogin,
    RATE_LIMIT_LOGIN_WINDOW_MS: rateLimitLoginWindowMs,
    trustProxy,
    rateLimitGlobal,
    rateLimitLogin,
    rateLimitLoginWindowMs,
    allowedOrigins
  } as const;
}

export const env = parseEnv();
export type EnvConfig = typeof env;

export type AssistantProvider = 'openai' | 'anthropic' | 'gemini';

export function getAssistantEnvConfig(): {
  enabled: boolean;
  apiKey: string;
  provider: AssistantProvider;
  model: string;
  baseUrl: string;
} {
  const rawKey =
    env.NODE_ENV === 'test'
      ? (process.env.ASSISTANT_API_KEY ?? env.ASSISTANT_API_KEY)
      : env.ASSISTANT_API_KEY;
  const apiKey = rawKey.trim();

  const rawProvider = (
    env.NODE_ENV === 'test'
      ? (process.env.ASSISTANT_PROVIDER ?? env.ASSISTANT_PROVIDER)
      : env.ASSISTANT_PROVIDER
  )
    .trim()
    .toLowerCase();
  const provider: AssistantProvider =
    rawProvider === 'anthropic' || rawProvider === 'gemini' ? rawProvider : 'openai';

  const model = (
    env.NODE_ENV === 'test'
      ? (process.env.ASSISTANT_MODEL ?? env.ASSISTANT_MODEL)
      : env.ASSISTANT_MODEL
  ).trim();

  const baseUrl = (
    env.NODE_ENV === 'test'
      ? (process.env.ASSISTANT_BASE_URL ?? env.ASSISTANT_BASE_URL)
      : env.ASSISTANT_BASE_URL
  ).trim();

  return {
    enabled: apiKey.length > 0,
    apiKey,
    provider,
    model,
    baseUrl
  };
}

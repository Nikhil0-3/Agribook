import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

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
  APMC_API_KEY: z.string().optional().default(''),
  APMC_RESOURCE_ID: z
    .string()
    .optional()
    .default('9ef84268-d588-465a-a308-a864a43d0070'),
  WEATHER_API_KEY: z.string().optional().default(''),
  UPLOAD_DIR: z.string().trim().min(1).optional().default('uploads'),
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
  )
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
  const trustProxy = data.TRUST_PROXY;
  const rateLimitGlobal = data.RATE_LIMIT_GLOBAL ?? (isProduction ? 300 : 5000);
  const rateLimitLogin = data.RATE_LIMIT_LOGIN ?? (isProduction ? 5 : 50);
  const allowedOrigins = data.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    ...data,
    RATE_LIMIT_GLOBAL: rateLimitGlobal,
    RATE_LIMIT_LOGIN: rateLimitLogin,
    trustProxy,
    rateLimitGlobal,
    rateLimitLogin,
    allowedOrigins
  } as const;
}

export const env = parseEnv();
export type EnvConfig = typeof env;

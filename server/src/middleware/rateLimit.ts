import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { fail } from '../utils/respond.js';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const RESET_MAX_PER_HOUR = 10;
const WEBAUTHN_MAX_PER_WINDOW = 20;
const ASSISTANT_MAX_PER_HOUR = 20;

function computeRemainingSeconds(req: Request, fallbackMs: number): number {
  const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
  const remainingMs = resetTime ? Math.max(1000, resetTime.getTime() - Date.now()) : fallbackMs;
  return Math.max(1, Math.ceil(remainingMs / 1000));
}

export const globalLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: env.rateLimitGlobal,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    fail(res, 429, 'RATE_LIMITED', 'Too many requests, please try again later');
  }
});

export function createTimedLoginLimiter(options?: {
  limit?: number;
  windowMs?: number;
}) {
  const windowMs = options?.windowMs ?? env.rateLimitLoginWindowMs;
  const maxAttempts = options?.limit ?? env.rateLimitLogin;
  return rateLimit({
    windowMs,
    limit: maxAttempts,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req: Request) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const identifier = String(body.phone ?? body.username ?? '').trim().toLowerCase();
      if (identifier) {
        return `login:phone:${identifier}`;
      }
      return `login:ip:${ipKeyGenerator(req.ip ?? 'unknown')}`;
    },
    handler: (req: Request, res: Response) => {
      const remainingSeconds = computeRemainingSeconds(req, windowMs);
      const unlockAt = new Date(Date.now() + remainingSeconds * 1000).toISOString();
      res.setHeader('Retry-After', String(remainingSeconds));
      fail(
        res,
        429,
        'RATE_LIMITED',
        `Too many wrong attempts. Temporarily locked for ${remainingSeconds} seconds; auto-unlocks at ${unlockAt}.`,
        {
          retry_after_seconds: String(remainingSeconds),
          unlock_at: unlockAt,
          auto_unlock: 'true'
        }
      );
    }
  });
}

export const loginLimiter = createTimedLoginLimiter();

export const webAuthnLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: WEBAUTHN_MAX_PER_WINDOW,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const actorId = req.scope?.userId?.trim();
    const ip = ipKeyGenerator(req.ip ?? 'unknown');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const credId = String(body.credential_id ?? '').trim();
    if (actorId) return `webauthn:user:${actorId}`;
    if (credId) return `webauthn:${ip}:${credId}`;
    return `webauthn:${ip}`;
  },
  handler: (req: Request, res: Response) => {
    const remainingSeconds = computeRemainingSeconds(req, FIFTEEN_MINUTES_MS);
    res.setHeader('Retry-After', String(remainingSeconds));
    fail(
      res,
      429,
      'RATE_LIMITED',
      `Too many biometric verification requests. Please try again in ${remainingSeconds} seconds.`,
      { retry_after_seconds: String(remainingSeconds) }
    );
  }
});

export const resetLimiter = rateLimit({
  windowMs: ONE_HOUR_MS,
  limit: RESET_MAX_PER_HOUR,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const actorId = req.scope?.userId?.trim();
    if (actorId) return `reset:${actorId}`;
    return `reset:ip:${ipKeyGenerator(req.ip ?? 'unknown')}`;
  },
  handler: (req: Request, res: Response) => {
    const remainingSeconds = computeRemainingSeconds(req, ONE_HOUR_MS);
    const waitMinutes = Math.max(1, Math.ceil(remainingSeconds / 60));
    res.setHeader('Retry-After', String(remainingSeconds));
    fail(
      res,
      429,
      'RATE_LIMITED',
      `Too many credential reset attempts. Please try again in ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'}.`,
      { retry_after_seconds: String(remainingSeconds) }
    );
  }
});

export const assistantLimiter = rateLimit({
  windowMs: ONE_HOUR_MS,
  limit: ASSISTANT_MAX_PER_HOUR,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const actorId = req.scope?.userId?.trim();
    if (actorId) return `assistant:${actorId}`;
    return `assistant:ip:${ipKeyGenerator(req.ip ?? 'unknown')}`;
  },
  handler: (req: Request, res: Response) => {
    const remainingSeconds = computeRemainingSeconds(req, ONE_HOUR_MS);
    res.setHeader('Retry-After', String(remainingSeconds));
    fail(
      res,
      429,
      'RATE_LIMITED',
      `Assistant rate limit reached (20 questions per hour). Please try again in ${remainingSeconds} seconds.`,
      { retry_after_seconds: String(remainingSeconds) }
    );
  }
});

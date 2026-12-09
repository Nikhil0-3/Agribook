import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { fail } from '../utils/respond.js';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const RESET_MAX_PER_HOUR = 10;

export const globalLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: env.rateLimitGlobal,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    fail(res, 429, 'RATE_LIMITED', 'Too many requests, please try again later');
  }
});

export const loginLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: env.rateLimitLogin,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const ip = ipKeyGenerator(req.ip ?? 'unknown');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const identifier = String(body.phone ?? body.username ?? '').trim().toLowerCase();
    return `${ip}:${identifier}`;
  },
  handler: (_req: Request, res: Response) => {
    fail(res, 429, 'RATE_LIMITED', 'Too many wrong PIN attempts. Try again in 15 minutes.');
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
    const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
    const waitMs = resetTime ? Math.max(60_000, resetTime.getTime() - Date.now()) : ONE_HOUR_MS;
    const waitMinutes = Math.max(1, Math.ceil(waitMs / 60_000));
    fail(
      res,
      429,
      'RATE_LIMITED',
      `Too many credential reset attempts. Please try again in ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'}.`
    );
  }
});

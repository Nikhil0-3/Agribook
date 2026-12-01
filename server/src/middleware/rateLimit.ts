import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { fail } from '../utils/respond.js';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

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

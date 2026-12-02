import crypto from 'crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { notifyOverdueReceivables } from '../jobs/overdueReceivables.job.js';
import { runMandiSyncAllFarms } from '../jobs/syncMandi.job.js';
import { expireStaleRequests } from '../services/request.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/respond.js';

const router = Router();

function safeCompareSecret(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function requireJobSecret(req: Request, _res: Response, next: NextFunction): void {
  const expectedSecret = (process.env.JOB_SECRET ?? '').trim();
  if (!expectedSecret) {
    next(new AppError(401, 'UNAUTHORIZED', 'Valid JOB_SECRET header is required'));
    return;
  }

  const headerSecret = (req.get('x-job-secret') ?? '').trim();
  const authHeader = (req.get('authorization') ?? '').trim();
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const provided = headerSecret || bearerSecret;

  if (!provided || !safeCompareSecret(expectedSecret, provided)) {
    next(new AppError(401, 'UNAUTHORIZED', 'Valid JOB_SECRET header is required'));
    return;
  }

  next();
}

router.post(
  '/run/:job',
  requireJobSecret,
  asyncHandler(async (req, res) => {
    const job = String(req.params.job ?? '').trim().toLowerCase();
    const force = String(req.query.force ?? '').toLowerCase() === 'true';
    const ranAt = new Date().toISOString();

    if (job === 'mandi-sync') {
      const summary = await runMandiSyncAllFarms({ force });
      ok(res, { job, ran_at: ranAt, summary });
      return;
    }

    if (job === 'expire-requests') {
      const summary = await expireStaleRequests();
      ok(res, { job, ran_at: ranAt, summary });
      return;
    }

    if (job === 'overdue-receivables') {
      const summary = await notifyOverdueReceivables();
      ok(res, { job, ran_at: ranAt, summary });
      return;
    }

    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'Unsupported job. Expected one of: mandi-sync, expire-requests, overdue-receivables',
      { job: 'Must be mandi-sync, expire-requests, or overdue-receivables' }
    );
  })
);

export default router;

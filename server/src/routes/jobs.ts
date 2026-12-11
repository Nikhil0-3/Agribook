import crypto from 'crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  enqueueJobRun,
  getAllJobsStatusSummary,
  getJobRunById,
  listJobRuns
} from '../services/jobRun.service.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parsePagination } from '../utils/pagination.js';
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
    const accepted = await enqueueJobRun(job, { force });
    ok(res, accepted, undefined, 202);
  })
);

router.get(
  '/status',
  authenticate,
  authorize('owner', 'superadmin'),
  asyncHandler(async (_req, res) => {
    const jobs = await getAllJobsStatusSummary();
    ok(res, jobs);
  })
);

router.get(
  '/runs',
  requireJobSecret,
  asyncHandler(async (req, res) => {
    const { page, limit } = parsePagination(req);
    const runs = await listJobRuns(limit);
    ok(res, runs, buildMeta(page, limit, runs.length));
  })
);

router.get(
  '/runs/:id',
  requireJobSecret,
  asyncHandler(async (req, res) => {
    const run = await getJobRunById(String(req.params.id ?? ''));
    ok(res, run);
  })
);

export default router;

import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { createRequire } from 'module';
import { getLogRetentionStatus, readRecentAppLogErrors } from '../config/logger.js';
import JobRun from '../db/models/JobRun.js';
import MarketSyncRun from '../db/models/MarketSyncRun.js';
import { getScope, resolveWriteFarmId } from '../db/scope.js';
import { authenticate, authorize, requireCapability } from '../middleware/auth.js';
import { closeCropYear, listCropYearClosings } from '../services/cycle.service.js';
import {
  exportAnonymisedResearchDataset,
  exportCurrentFarmArchive,
  exportFarmAuditCsv,
  getCurrentFarm,
  searchFarmAudit,
  updateCurrentFarm
} from '../services/farm.service.js';
import { getCreditProfileForFarm } from '../services/creditProfile.service.js';
import { generateCreditProfilePdfBuffer } from '../services/pdf.service.js';
import { AppError } from '../utils/errors.js';
import { getFarmPlanUsage } from '../services/plan.service.js';
import { getAllJobsStatusSummary } from '../services/jobRun.service.js';
import {
  createPeriodLock,
  listPeriodLocks,
  unlockPeriodLock
} from '../services/periodLock.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json') as { version?: string };

const router = Router();
router.use(authenticate);

const updateFarmSchema = z.object({
  name: z.string().trim().min(1, 'Farm name is required').optional(),
  village: z.string().trim().optional(),
  district: z.string().trim().optional(),
  area_unit: z.enum(['guntha', 'acre', 'hectare']).optional(),
  language: z.enum(['mr', 'hi', 'en']).optional(),
  settings: z
    .object({
      day_hours: z.coerce.number().positive().max(24).optional(),
      overtime_multiplier: z.coerce.number().positive().max(5).optional(),
      labour_advance_limit_paise: z.coerce.number().int().nonnegative().optional(),
      transport_as_deduction: z.boolean().optional(),
      worker_self_mark: z.boolean().optional(),
      mandi_transport_paise_per_qtl_km: z.coerce.number().int().nonnegative().max(10000).optional(),
      road_distance_factor: z.coerce.number().min(1).max(5).optional(),
      orchard_year_start_month: z.coerce.number().int().min(1).max(12).optional(),
      expense_approval_threshold_paise: z.coerce.number().int().nonnegative().optional(),
      reference_yields: z
        .array(
          z.object({
            crop_key: z.string().trim().min(1).max(64),
            yield_kg_per_acre: z.coerce.number().positive().max(200000)
          })
        )
        .max(50)
        .optional()
    })
    .optional()
});

router.get(
  '/current',
  requireCapability('farm.manage'),
  asyncHandler(async (req, res) => {
    const farm = await getCurrentFarm(req);
    ok(res, farm);
  })
);

const creditProfileQuerySchema = z.object({
  format: z.enum(['json', 'pdf']).optional().default('json'),
  lang: z.enum(['en', 'mr', 'hi']).optional()
});

async function handleCreditProfileRequest(
  req: import('express').Request,
  res: import('express').Response,
  forcedFormat?: 'pdf'
) {
  const query = creditProfileQuerySchema.parse({
    format: forcedFormat ?? req.query.format,
    lang: req.query.lang
  });
  const profile = await getCreditProfileForFarm(req, {
    lang: query.lang,
    format: query.format
  });
  if (query.format === 'pdf') {
    if (profile.status !== 'ready') {
      throw new AppError(409, 'INSUFFICIENT_HISTORY', profile.guard.message, {
        missing: profile.guard.missing.join(','),
        days_remaining: String(profile.guard.days_remaining)
      });
    }
    const pdfLang = query.lang ?? 'en';
    const pdfBuffer = await generateCreditProfilePdfBuffer(profile, pdfLang);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="agribook-credit-profile.pdf"');
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.send(pdfBuffer);
    return;
  }
  ok(res, profile);
}

router.get(
  '/current/credit-profile',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    await handleCreditProfileRequest(req, res);
  })
);

router.get(
  '/current/credit-profile.pdf',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    await handleCreditProfileRequest(req, res, 'pdf');
  })
);

router.get(
  '/current/usage',
  requireCapability('farm.manage'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const usage = await getFarmPlanUsage(farmId);
    ok(res, usage);
  })
);

router.patch(
  '/current',
  requireCapability('settings.manage'),
  asyncHandler(async (req, res) => {
    const body = updateFarmSchema.parse(req.body);
    const farm = await updateCurrentFarm(req, body);
    ok(res, farm);
  })
);

const exportQuerySchema = z.object({
  format: z.enum(['json', 'csv', 'xlsx']).optional().default('json')
});

router.get(
  '/current/export',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const { format } = exportQuerySchema.parse({ format: req.query.format });
    const exported = await exportCurrentFarmArchive(req, format);
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('Content-Length', String(exported.buffer.length));
    res.setHeader('X-Export-Counts', JSON.stringify(exported.counts));
    res.setHeader('X-Export-Total', String(exported.total_records));
    res.send(exported.buffer);
  })
);

const createLockSchema = z.object({
  scope_type: z.enum(['month', 'season', 'year']),
  label: z.string().trim().min(1, 'Period label is required').max(80),
  lock_date: z.string().trim().min(1, 'Lock date is required'),
  crop_year: z.coerce.number().int().nullable().optional(),
  note: z.string().trim().max(300).optional().default('')
});

const unlockLockSchema = z.object({
  reason: z.string().trim().min(3, 'Unlock reason must be at least 3 characters').max(300)
});

const yearEndCloseSchema = z.object({
  crop_year: z.coerce.number().int().min(2000).max(2100),
  cycle_id: z.string().trim().nullable().optional().default(null),
  next_cycle_id: z.string().trim().nullable().optional().default(null),
  note: z.string().trim().max(300).optional().default('')
});

router.get(
  '/current/period-locks',
  authenticate,
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const locks = await listPeriodLocks(farmId);
    ok(res, locks);
  })
);

router.post(
  '/current/period-locks',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const body = createLockSchema.parse(req.body);
    const created = await createPeriodLock(body, {
      farmId,
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, created, undefined, 201);
  })
);

router.post(
  '/current/period-locks/:id/unlock',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const { reason } = unlockLockSchema.parse(req.body);
    const unlocked = await unlockPeriodLock(String(req.params.id ?? ''), reason, {
      farmId,
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, unlocked);
  })
);

router.get(
  '/current/audit',
  requireCapability('audit.read'),
  asyncHandler(async (req, res) => {
    const result = await searchFarmAudit(req);
    ok(res, result.items, result.meta);
  })
);

router.get(
  '/current/audit/export',
  requireCapability('audit.read'),
  asyncHandler(async (req, res) => {
    const exported = await exportFarmAuditCsv(req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('X-Audit-Export-Count', String(exported.count));
    res.send(exported.csv);
  })
);

router.get(
  '/current/year-end-closings',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const cycleId = typeof req.query.cycle_id === 'string' ? req.query.cycle_id : undefined;
    const rows = await listCropYearClosings(farmId, cycleId);
    ok(res, rows);
  })
);

router.post(
  '/current/year-end-close',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const body = yearEndCloseSchema.parse(req.body);
    const result = await closeCropYear(req, body);
    ok(res, result, undefined, 201);
  })
);

router.get(
  '/current/research-export',
  authorize('owner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const dataset = await exportAnonymisedResearchDataset(req);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="agribook-research-dataset-${new Date().toISOString().slice(0, 10)}.json"`
    );
    ok(res, dataset);
  })
);

router.get(
  '/current/operations/jobs',
  authorize('owner', 'superadmin'),
  asyncHandler(async (_req, res) => {
    const jobs = await getAllJobsStatusSummary();
    ok(res, jobs);
  })
);

router.get(
  '/current/operations/health',
  authorize('owner', 'superadmin'),
  asyncHandler(async (_req, res) => {
    let dbConnected = false;
    let dbLatencyMs: number | null = null;
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      const t0 = performance.now();
      try {
        await mongoose.connection.db.admin().ping();
        dbConnected = true;
        dbLatencyMs = Math.round((performance.now() - t0) * 100) / 100;
      } catch {
        dbConnected = false;
      }
    }

    const [jobs, failedJobs, failedSyncs] = await Promise.all([
      getAllJobsStatusSummary(),
      JobRun.find({ status: 'failed' }).sort({ accepted_at: -1 }).limit(10).lean(),
      MarketSyncRun.find({ status: { $in: ['failed', 'no_data_from_source'] } })
        .sort({ started_at: -1 })
        .limit(10)
        .lean()
    ]);

    const recentErrors = [
      ...failedJobs.map((j) => ({
        source: `job:${j.job}`,
        time: (j.finished_at ?? j.accepted_at).toISOString(),
        level: 'error',
        message: j.error || 'Background job failed'
      })),
      ...failedSyncs.map((s) => ({
        source: 'market-sync',
        time: (s.finished_at ?? s.started_at).toISOString(),
        level: s.status === 'failed' ? 'error' : 'warn',
        message: s.error || `Market sync status: ${s.status} (HTTP ${s.upstream_status ?? '-'})`
      })),
      ...readRecentAppLogErrors(15).map((e) => ({
        source: 'app-log',
        time: e.time,
        level: e.level,
        message: e.msg
      }))
    ]
      .sort((a, b) => b.time.localeCompare(a.time))
      .slice(0, 20);

    ok(res, {
      status: dbConnected ? 'healthy' : 'degraded',
      db_connected: dbConnected,
      db_latency_ms: dbLatencyMs,
      uptime_seconds: Math.floor(process.uptime()),
      version: pkg.version ?? '2.0.0',
      jobs,
      log_retention: getLogRetentionStatus(),
      recent_errors: recentErrors
    });
  })
);

export default router;

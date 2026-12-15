import mongoose from 'mongoose';
import { logger } from '../config/logger.js';
import JobRun from '../db/models/JobRun.js';
import { runMandiRetentionJob } from '../jobs/mandiRetention.job.js';
import { notifyOverdueReceivables } from '../jobs/overdueReceivables.job.js';
import { runDailyExpenseReminderJob } from '../jobs/dailyExpenseReminder.job.js';
import { runMandiSyncAllFarms } from '../jobs/syncMandi.job.js';
import { runBalanceAssertJob } from '../jobs/balanceAssert.job.js';
import { runAnomalyScanJob } from '../jobs/anomalyScan.job.js';
import { runForecastRefreshJob } from '../jobs/forecastRefresh.job.js';
import { runYieldRefreshJob } from '../jobs/yieldRefresh.job.js';
import { AppError } from '../utils/errors.js';
import { notifyExpiredPendingSettlements } from './ledger.service.js';
import { expireStaleRequests } from './request.service.js';
import { sendMonthlyOwnerSummaries } from './notification.service.js';

export const SUPPORTED_JOBS = [
  'mandi-sync',
  'mandi-retention',
  'expire-requests',
  'overdue-receivables',
  'monthly-summary',
  'daily-expense-reminder',
  'balance-assert',
  'anomaly-scan',
  'forecast-refresh',
  'yield-refresh'
] as const;

export type SupportedJobName = (typeof SUPPORTED_JOBS)[number];

export const JOB_STALE_LOCK_MS = 30 * 60 * 1000;

let indexesReadyPromise: Promise<void> | null = null;
const activeBackgroundPromises = new Set<Promise<void>>();

export async function ensureJobRunIndexes(): Promise<void> {
  if (!indexesReadyPromise) {
    indexesReadyPromise = JobRun.syncIndexes()
      .then(() => undefined)
      .catch((err) => {
        indexesReadyPromise = null;
        throw err;
      });
  }
  await indexesReadyPromise;
}

export function resetJobRunIndexPromiseForTests(): void {
  indexesReadyPromise = null;
}

export async function waitForActiveJobRuns(): Promise<void> {
  await Promise.allSettled(Array.from(activeBackgroundPromises));
}

export function isSupportedJob(name: string): name is SupportedJobName {
  return (SUPPORTED_JOBS as readonly string[]).includes(name);
}

export type JobExecutor = (
  job: SupportedJobName,
  options: { force?: boolean }
) => Promise<unknown>;

async function defaultExecuteJob(job: SupportedJobName, options: { force?: boolean }): Promise<unknown> {
  if (job === 'mandi-sync') {
    return runMandiSyncAllFarms({ force: Boolean(options.force) });
  }
  if (job === 'mandi-retention') {
    return runMandiRetentionJob();
  }
  if (job === 'expire-requests') {
    const [requestsRes, settlementRes] = await Promise.all([
      expireStaleRequests(),
      notifyExpiredPendingSettlements()
    ]);
    return {
      ...requestsRes,
      pending_settlements_notified: settlementRes.notified_count
    };
  }
  if (job === 'monthly-summary') {
    return sendMonthlyOwnerSummaries();
  }
  if (job === 'daily-expense-reminder') {
    return runDailyExpenseReminderJob();
  }
  if (job === 'balance-assert') {
    return runBalanceAssertJob();
  }
  if (job === 'anomaly-scan') {
    return runAnomalyScanJob();
  }
  if (job === 'forecast-refresh') {
    return runForecastRefreshJob();
  }
  if (job === 'yield-refresh') {
    return runYieldRefreshJob();
  }
  return notifyOverdueReceivables();
}

export async function expireStaleJobLocks(
  job: SupportedJobName,
  now = new Date()
): Promise<number> {
  const staleCutoff = new Date(now.getTime() - JOB_STALE_LOCK_MS);
  const staleRuns = await JobRun.find({
    job,
    status: { $in: ['queued', 'running'] },
    accepted_at: { $lt: staleCutoff }
  })
    .select('_id accepted_at started_at')
    .lean();

  let expiredCount = 0;
  for (const stale of staleRuns) {
    const refTime = stale.started_at ?? stale.accepted_at;
    const durationMs = Math.max(0, now.getTime() - refTime.getTime());
    const res = await JobRun.updateOne(
      { _id: stale._id, status: { $in: ['queued', 'running'] } },
      {
        $set: {
          status: 'failed',
          error: 'stale lock expired',
          finished_at: now,
          duration_ms: durationMs
        }
      }
    );
    expiredCount += res.modifiedCount;
  }
  return expiredCount;
}

async function runInBackground(
  runId: string,
  job: SupportedJobName,
  force: boolean,
  executor: JobExecutor
): Promise<void> {
  const startedAt = new Date();
  try {
    await JobRun.updateOne(
      { _id: runId },
      { $set: { status: 'running', started_at: startedAt } }
    );

    const summary = await executor(job, { force });
    const finishedAt = new Date();
    const durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());

    await JobRun.updateOne(
      { _id: runId },
      {
        $set: {
          status: 'succeeded',
          finished_at: finishedAt,
          duration_ms: durationMs,
          summary: summary ?? null,
          error: ''
        }
      }
    );
  } catch (err) {
    const finishedAt = new Date();
    const durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());
    const errMsg = err instanceof Error ? err.message : String(err);

    try {
      await JobRun.updateOne(
        { _id: runId },
        {
          $set: {
            status: 'failed',
            finished_at: finishedAt,
            duration_ms: durationMs,
            error: errMsg
          }
        }
      );
    } catch (updateErr) {
      logger.error({ run_id: runId, err: updateErr }, 'Failed recording failed job run state');
    }

    logger.error({ run_id: runId, job, err: errMsg }, 'Background job run failed');
  }
}

export async function enqueueJobRun(
  jobName: string,
  options: { force?: boolean; executor?: JobExecutor } = {}
): Promise<{
  run_id: string;
  job: SupportedJobName;
  accepted_at: string;
}> {
  const normalized = jobName.trim().toLowerCase();
  if (!isSupportedJob(normalized)) {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'Unsupported job. Expected one of: mandi-sync, expire-requests, overdue-receivables',
      { job: 'Must be mandi-sync, expire-requests, or overdue-receivables' }
    );
  }

  await ensureJobRunIndexes();

  const now = new Date();
  await expireStaleJobLocks(normalized, now);

  let runDoc;
  try {
    runDoc = await JobRun.create({
      job: normalized,
      status: 'queued',
      accepted_at: now
    });
  } catch (err) {
    const mongoCode = (err as { code?: number } | null)?.code;
    if (mongoCode === 11000) {
      const activeRun = await JobRun.findOne({
        job: normalized,
        status: { $in: ['queued', 'running'] }
      })
        .sort({ accepted_at: -1 })
        .select('_id')
        .lean();

      const activeId = activeRun?._id.toString() ?? '';
      throw new AppError(
        409,
        'JOB_ALREADY_RUNNING',
        `Job "${normalized}" is already running (run_id: ${activeId})`,
        { run_id: activeId }
      );
    }
    throw err;
  }

  const runId = runDoc._id.toString();
  const executor = options.executor ?? defaultExecuteJob;
  const force = Boolean(options.force);

  const timer = setImmediate(() => {
    const bgPromise = runInBackground(runId, normalized, force, executor).finally(() => {
      activeBackgroundPromises.delete(bgPromise);
    });
    activeBackgroundPromises.add(bgPromise);
  });
  timer.unref?.();

  return {
    run_id: runId,
    job: normalized,
    accepted_at: runDoc.accepted_at.toISOString()
  };
}

function serializeJobRun(doc: Record<string, unknown>) {
  const id = String(doc._id);
  return {
    id,
    run_id: id,
    job: doc.job,
    status: doc.status,
    accepted_at: doc.accepted_at,
    started_at: doc.started_at ?? null,
    finished_at: doc.finished_at ?? null,
    duration_ms: doc.duration_ms ?? null,
    summary: doc.summary ?? null,
    error: doc.error ?? ''
  };
}

export async function getJobRunById(id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Job run not found');
  }
  const doc = await JobRun.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Job run not found');
  }
  return serializeJobRun(doc as unknown as Record<string, unknown>);
}

export async function listJobRuns(limit = 20) {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit) || 20));
  const rows = await JobRun.find()
    .sort({ accepted_at: -1 })
    .limit(safeLimit)
    .lean();

  return rows.map((row) => serializeJobRun(row as unknown as Record<string, unknown>));
}

export interface JobStatusSummaryItem {
  job: SupportedJobName;
  last_status: 'queued' | 'running' | 'succeeded' | 'failed' | 'never_run';
  last_run_id: string | null;
  last_run_at: Date | null;
  started_at: Date | null;
  finished_at: Date | null;
  duration_ms: number | null;
  summary: unknown;
  error: string;
}

export async function getAllJobsStatusSummary(): Promise<JobStatusSummaryItem[]> {
  const latestByJobAgg = await JobRun.aggregate<{
    _id: string;
    latest: Record<string, unknown>;
  }>([
    { $sort: { accepted_at: -1 } },
    { $group: { _id: '$job', latest: { $first: '$$ROOT' } } }
  ]);

  const byJob = new Map(latestByJobAgg.map((entry) => [entry._id, entry.latest]));

  return SUPPORTED_JOBS.map((job) => {
    const doc = byJob.get(job);
    if (!doc) {
      return {
        job,
        last_status: 'never_run',
        last_run_id: null,
        last_run_at: null,
        started_at: null,
        finished_at: null,
        duration_ms: null,
        summary: null,
        error: ''
      };
    }

    return {
      job,
      last_status: doc.status as JobStatusSummaryItem['last_status'],
      last_run_id: String(doc._id),
      last_run_at: (doc.finished_at ?? doc.started_at ?? doc.accepted_at) as Date | null,
      started_at: (doc.started_at ?? null) as Date | null,
      finished_at: (doc.finished_at ?? null) as Date | null,
      duration_ms: typeof doc.duration_ms === 'number' ? doc.duration_ms : null,
      summary: doc.summary ?? null,
      error: typeof doc.error === 'string' ? doc.error : ''
    };
  });
}

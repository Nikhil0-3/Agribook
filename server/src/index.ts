import http from 'http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import mongoose from 'mongoose';

import { APP_NAME, env } from './config/env.js';
import { logger, startLogRetentionJob, stopLogRotationJob } from './config/logger.js';
import { auditLogger } from './middleware/audit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { waitForActiveJobRuns } from './services/jobRun.service.js';
import { verifyStatementByHash } from './services/report.service.js';
import { asyncHandler } from './utils/asyncHandler.js';
import { fail, ok } from './utils/respond.js';
import {
  isMongoClientClosedError,
  markServerShuttingDown,
  trackInFlightRequest,
  waitForInFlightOperations
} from './utils/shutdownState.js';

import healthRoutes from './routes/health.js';
import brandRoutes from './routes/brand.js';
import authRoutes from './routes/auth.js';
import plotRoutes from './routes/plots.js';
import cycleRoutes from './routes/cycles.js';
import partnershipRoutes from './routes/partnerships.js';
import farmRoutes from './routes/farms.js';
import cropRoutes from './routes/crops.js';
import workerRoutes from './routes/workers.js';
import attendanceRoutes from './routes/attendance.js';
import expenseRoutes from './routes/expenses.js';
import paymentRoutes from './routes/payments.js';
import dashboardRoutes from './routes/dashboard.js';
import revenueRoutes from './routes/revenue.js';
import receivablesRoutes from './routes/receivables.js';
import reportsRoutes from './routes/reports.js';
import marketRoutes from './routes/market.js';
import requestRoutes from './routes/requests.js';
import adminRoutes from './routes/admin.js';
import weatherRoutes from './routes/weather.js';
import placesRoutes from './routes/places.js';
import notificationRoutes from './routes/notifications.js';
import syncRoutes from './routes/sync.js';
import uploadRoutes, { serveFarmScopedUpload } from './routes/uploads.js';
import { authenticate } from './middleware/auth.js';
import jobRoutes from './routes/jobs.js';
import sprayRoutes from './routes/sprays.js';
import assistantRoutes from './routes/assistant.js';
import { startExpireRequestsJob, stopExpireRequestsJob } from './jobs/expireRequests.job.js';
import {
  startOverdueReceivablesJob,
  stopOverdueReceivablesJob
} from './jobs/overdueReceivables.job.js';
import { startMandiRetentionJob, stopMandiRetentionJob } from './jobs/mandiRetention.job.js';
import { startSyncMandiJob, stopSyncMandiJob } from './jobs/syncMandi.job.js';
import {
  startDailyExpenseReminderJob,
  stopDailyExpenseReminderJob
} from './jobs/dailyExpenseReminder.job.js';
import { startBalanceAssertJob, stopBalanceAssertJob } from './jobs/balanceAssert.job.js';
import { startAnomalyScanJob, stopAnomalyScanJob } from './jobs/anomalyScan.job.js';
import {
  startForecastRefreshJob,
  stopForecastRefreshJob
} from './jobs/forecastRefresh.job.js';
import { startYieldRefreshJob, stopYieldRefreshJob } from './jobs/yieldRefresh.job.js';

export function createApp() {
  const app = express();

  // App runs behind a reverse proxy (cloudflared, Render, Vercel); without hop count trust every request appears from the proxy IP.
  app.set('trust proxy', env.trustProxy);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          frameSrc: ["'self'", 'blob:', 'data:'],
          objectSrc: ["'self'", 'blob:'],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"]
        }
      },
      hsts:
        env.NODE_ENV === 'production'
          ? {
              maxAge: 31536000,
              includeSubDomains: true,
              preload: true
            }
          : false
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      exposedHeaders: ['Content-Disposition', 'X-Export-Counts', 'X-Export-Total']
    })
  );
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));
  app.use(trackInFlightRequest);
  app.use(globalLimiter);
  app.use(auditLogger);

  app.get('/uploads/:farmId/:kind/:filename', authenticate, serveFarmScopedUpload);
  app.use('/uploads', authenticate, (_req, res) => {
    fail(res, 404, 'NOT_FOUND', 'File not found');
  });
  app.use('/health', healthRoutes);

  const v1 = express.Router();
  v1.use('/health', healthRoutes);
  v1.use('/brand', brandRoutes);
  v1.get(
    '/verify/:hash',
    asyncHandler(async (req, res) => {
      const result = await verifyStatementByHash(String(req.params.hash ?? ''));
      if (!result.verified) {
        fail(res, 404, 'VERIFICATION_NOT_FOUND', result.status);
        return;
      }
      ok(res, result);
    })
  );
  v1.use('/auth', authRoutes);
  v1.use('/plots', plotRoutes);
  v1.use('/cycles', cycleRoutes);
  v1.use('/partnerships', partnershipRoutes);
  v1.use('/farms', farmRoutes);
  v1.use('/crops', cropRoutes);
  v1.use('/workers', workerRoutes);
  v1.use('/attendance', attendanceRoutes);
  v1.use('/expenses', expenseRoutes);
  v1.use('/payments', paymentRoutes);
  v1.use('/worker-payments', paymentRoutes);
  v1.use('/dashboard', dashboardRoutes);
  v1.use('/revenue', revenueRoutes);
  v1.use('/sales', revenueRoutes);
  v1.use('/receivables', receivablesRoutes);
  v1.use('/reports', reportsRoutes);
  v1.use('/market', marketRoutes);
  v1.use('/requests', requestRoutes);
  v1.use('/admin', adminRoutes);
  v1.use('/weather', weatherRoutes);
  v1.use('/places', placesRoutes);
  v1.use('/notifications', notificationRoutes);
  v1.use('/sync', syncRoutes);
  v1.use('/uploads', uploadRoutes);
  v1.use('/jobs', jobRoutes);
  v1.use('/sprays', sprayRoutes);
  v1.use('/assistant', assistantRoutes);

  app.use('/api/v1', v1);

  app.use((_req, res) => {
    fail(res, 404, 'NOT_FOUND', 'Route not found');
  });

  app.use(errorHandler);

  return app;
}

export const app = createApp();

let server: http.Server | null = null;

async function start(): Promise<void> {
  try {
    await mongoose.connect(env.MONGODB_URI);
    logger.info('Connected to MongoDB Atlas');
  } catch (err) {
    logger.error({ err }, 'MongoDB connection error');
  }

  server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        webauthn_rp_id: env.WEBAUTHN_RP_ID
      },
      `${APP_NAME} API listening`
    );
  });
  startLogRetentionJob();
  if (env.disableCron) {
    logger.info({ disable_cron: true }, 'In-process node-cron jobs disabled via DISABLE_CRON=true');
  } else {
    startExpireRequestsJob();
    startSyncMandiJob();
    startMandiRetentionJob();
    startOverdueReceivablesJob();
    startDailyExpenseReminderJob();
    startBalanceAssertJob();
    startAnomalyScanJob();
    startForecastRefreshJob();
    startYieldRefreshJob();
  }
}

let shutdownPromise: Promise<void> | null = null;

export interface ShutdownHooks {
  httpServer?: http.Server | null;
  stopJobs?: () => void;
  waitForJobs?: () => Promise<void>;
  waitForRequests?: (timeoutMs?: number) => Promise<void>;
  closeDb?: () => Promise<void>;
  exit?: (code: number) => void;
}

export async function performGracefulShutdown(
  signal: string,
  hooks: ShutdownHooks = {}
): Promise<void> {
  logger.info({ signal }, 'Shutdown signal received');
  // 1. Stop accepting new HTTP requests and scheduled cron triggers immediately
  markServerShuttingDown();
  if (hooks.stopJobs) {
    hooks.stopJobs();
  } else {
    stopLogRotationJob();
    stopExpireRequestsJob();
    stopSyncMandiJob();
    stopMandiRetentionJob();
    stopOverdueReceivablesJob();
    stopDailyExpenseReminderJob();
    stopBalanceAssertJob();
    stopAnomalyScanJob();
    stopForecastRefreshJob();
    stopYieldRefreshJob();
  }

  // 2. Stop listening for new connections and await all in-flight HTTP + job operations
  const targetServer = hooks.httpServer !== undefined ? hooks.httpServer : server;
  if (targetServer) {
    targetServer.closeIdleConnections?.();
    await new Promise<void>((resolve, reject) => {
      targetServer.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    }).catch((err) => {
      logger.warn({ err }, 'HTTP server close interrupted during shutdown');
    });
  }

  const waitReqFn = hooks.waitForRequests ?? waitForInFlightOperations;
  const waitJobFn = hooks.waitForJobs ?? waitForActiveJobRuns;
  await Promise.allSettled([waitReqFn(10_000), waitJobFn()]);

  // 3. Close MongoDB client only after in-flight operations settle; treat MongoClientClosedError as expected
  if (hooks.closeDb) {
    await hooks.closeDb().catch((err) => {
      if (isMongoClientClosedError(err)) {
        logger.debug({ err }, 'MongoDB client already closed during shutdown');
        return;
      }
      logger.warn({ err }, 'Error closing MongoDB connection during shutdown');
    });
  } else if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close().catch((err) => {
      if (isMongoClientClosedError(err)) {
        logger.debug({ err }, 'MongoDB client already closed during shutdown');
        return;
      }
      logger.warn({ err }, 'Error closing MongoDB connection during shutdown');
    });
  }

  logger.info('Graceful shutdown complete');
  (hooks.exit ?? process.exit)(0);
}

function shutdown(signal: string): Promise<void> {
  if (!shutdownPromise) {
    shutdownPromise = performGracefulShutdown(signal);
  }
  return shutdownPromise;
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

if (env.NODE_ENV !== 'test') {
  void start();
}

export default app;

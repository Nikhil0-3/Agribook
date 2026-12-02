import { Router } from 'express';
import mongoose from 'mongoose';
import { createRequire } from 'module';
import { fail, ok } from '../utils/respond.js';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json') as { version?: string };

const router = Router();

router.get('/', (_req, res) => {
  ok(res, {
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    version: pkg.version ?? '2.0.0',
    uptime: Math.floor(process.uptime())
  });
});

router.get('/ready', async (_req, res) => {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    fail(res, 503, 'SERVICE_UNAVAILABLE', 'Database is unreachable', {
      db: 'disconnected'
    });
    return;
  }

  try {
    await mongoose.connection.db.admin().ping();
    ok(res, {
      status: 'ready',
      db: 'connected',
      version: pkg.version ?? '2.0.0',
      uptime: Math.floor(process.uptime())
    });
  } catch {
    fail(res, 503, 'SERVICE_UNAVAILABLE', 'Database ping failed', {
      db: 'unreachable'
    });
  }
});

export default router;

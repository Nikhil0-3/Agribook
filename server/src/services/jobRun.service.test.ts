import type http from 'node:http';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../index.js';
import JobRun from '../db/models/JobRun.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import {
  enqueueJobRun,
  JOB_STALE_LOCK_MS,
  resetJobRunIndexPromiseForTests,
  waitForActiveJobRuns
} from './jobRun.service.js';

describe('async job runner endpoints and DB-backed locking', () => {
  const testSecret = 'test-job-secret-9988';
  let prevSecret: string | undefined;
  let srv: http.Server | undefined;
  let baseUrl = '';

  beforeAll(async () => {
    prevSecret = process.env.JOB_SECRET;
    process.env.JOB_SECRET = testSecret;
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName });
    assertTestDbName(mongoose.connection.db?.databaseName);
    resetJobRunIndexPromiseForTests();
    await JobRun.syncIndexes();

    srv = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    await waitForActiveJobRuns();
    await JobRun.deleteMany({});
  });

  afterAll(async () => {
    await waitForActiveJobRuns();
    await JobRun.deleteMany({});
    if (prevSecret === undefined) {
      delete process.env.JOB_SECRET;
    } else {
      process.env.JOB_SECRET = prevSecret;
    }
    if (srv) {
      await new Promise<void>((resolve) => srv?.close(() => resolve()));
    }
    await mongoose.disconnect();
  });

  it('returns 202 immediately, transitions queued -> running -> succeeded, and lists recent runs', async () => {
    const postRes = await fetch(`${baseUrl}/api/v1/jobs/run/expire-requests`, {
      method: 'POST',
      headers: { 'x-job-secret': testSecret }
    });
    const postJson = (await postRes.json()) as {
      data: { run_id: string; job: string; accepted_at: string };
    };

    expect(postRes.status).toBe(202);
    const runId = postJson.data.run_id;
    expect(runId).toMatch(/^[0-9a-f]{24}$/i);
    expect(postJson.data.job).toBe('expire-requests');
    expect(typeof postJson.data.accepted_at).toBe('string');

    let latestStatus = '';
    let getBody: Record<string, unknown> = {};
    for (let i = 0; i < 40; i++) {
      const poll = await fetch(`${baseUrl}/api/v1/jobs/runs/${runId}`, {
        headers: { 'x-job-secret': testSecret }
      });
      expect(poll.status).toBe(200);
      const pollJson = (await poll.json()) as { data: Record<string, unknown> };
      getBody = pollJson.data;
      latestStatus = String(getBody.status ?? '');
      if (latestStatus === 'succeeded' || latestStatus === 'failed') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    expect(latestStatus).toBe('succeeded');
    expect(getBody.summary).toBeDefined();
    expect(getBody.started_at).not.toBeNull();
    expect(getBody.finished_at).not.toBeNull();

    const listRes = await fetch(`${baseUrl}/api/v1/jobs/runs?limit=20`, {
      headers: { 'x-job-secret': testSecret }
    });
    const listJson = (await listRes.json()) as { data: Array<{ run_id: string }> };
    expect(listRes.status).toBe(200);
    expect(Array.isArray(listJson.data)).toBe(true);
    expect(listJson.data.some((r) => r.run_id === runId)).toBe(true);
  });

  it('rejects concurrent job with 409 JOB_ALREADY_RUNNING and expires stale locks older than 30 minutes', async () => {
    let releaseDeferred!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseDeferred = resolve;
    });

    const first = await enqueueJobRun('overdue-receivables', {
      executor: async () => {
        await deferred;
        return { notified_count: 0 };
      }
    });

    const concurrentRes = await fetch(`${baseUrl}/api/v1/jobs/run/overdue-receivables`, {
      method: 'POST',
      headers: { 'x-job-secret': testSecret }
    });
    const concurrentJson = (await concurrentRes.json()) as {
      error: { code: string; fields: { run_id: string } };
    };

    expect(concurrentRes.status).toBe(409);
    expect(concurrentJson.error.code).toBe('JOB_ALREADY_RUNNING');
    expect(concurrentJson.error.fields.run_id).toBe(first.run_id);

    releaseDeferred();
    await waitForActiveJobRuns();

    const completed = await fetch(`${baseUrl}/api/v1/jobs/runs/${first.run_id}`, {
      headers: { 'x-job-secret': testSecret }
    });
    const completedJson = (await completed.json()) as { data: { status: string } };
    expect(completedJson.data.status).toBe('succeeded');

    // Insert a stale running lock older than 30 minutes and verify it expires on next trigger
    const staleDate = new Date(Date.now() - (JOB_STALE_LOCK_MS + 60_000));
    const staleDoc = await JobRun.create({
      job: 'expire-requests',
      status: 'running',
      accepted_at: staleDate,
      started_at: staleDate
    });

    const nextRes = await fetch(`${baseUrl}/api/v1/jobs/run/expire-requests`, {
      method: 'POST',
      headers: { 'x-job-secret': testSecret }
    });
    const nextJson = (await nextRes.json()) as { data: { run_id: string } };
    expect(nextRes.status).toBe(202);
    expect(nextJson.data.run_id).not.toBe(staleDoc._id.toString());

    await waitForActiveJobRuns();

    const reloadedStale = await JobRun.findById(staleDoc._id).lean();
    expect(reloadedStale?.status).toBe('failed');
    expect(reloadedStale?.error).toBe('stale lock expired');
  });
});

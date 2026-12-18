import type { NextFunction, Request, Response } from 'express';
import { fail } from './respond.js';

let shuttingDown = false;
const activeRequestFinishPromises = new Set<Promise<void>>();
const activeBackgroundTasks = new Set<Promise<unknown>>();

export function isShuttingDown(): boolean {
  return shuttingDown;
}

export function markServerShuttingDown(): void {
  shuttingDown = true;
}

export function resetShutdownStateForTests(): void {
  shuttingDown = false;
  activeRequestFinishPromises.clear();
  activeBackgroundTasks.clear();
}

export function isMongoClientClosedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as {
    name?: unknown;
    message?: unknown;
    code?: unknown;
    constructor?: { name?: unknown };
  };
  if (candidate.name === 'MongoClientClosedError') return true;
  if (candidate.constructor?.name === 'MongoClientClosedError') return true;
  if (candidate.code === 'ERR_MONGODB_CLIENT_CLOSED') return true;
  if (
    typeof candidate.message === 'string' &&
    /MongoClientClosedError|client was closed/i.test(candidate.message)
  ) {
    return true;
  }
  return false;
}

export function trackBackgroundTask<T>(promise: Promise<T>): Promise<T> {
  activeBackgroundTasks.add(promise);
  void promise.finally(() => {
    activeBackgroundTasks.delete(promise);
  });
  return promise;
}

export function trackInFlightRequest(req: Request, res: Response, next: NextFunction): void {
  if (shuttingDown) {
    res.setHeader('Connection', 'close');
    fail(res, 503, 'SERVER_SHUTTING_DOWN', 'Server is shutting down');
    return;
  }

  let settled = false;
  let resolveReq: (() => void) | null = null;
  const donePromise = new Promise<void>((resolve) => {
    resolveReq = resolve;
  });
  const finish = () => {
    if (settled) return;
    settled = true;
    activeRequestFinishPromises.delete(donePromise);
    resolveReq?.();
  };

  activeRequestFinishPromises.add(donePromise);
  res.once('finish', finish);
  res.once('close', finish);
  void req;
  next();
}

export async function waitForInFlightOperations(timeoutMs = 10_000): Promise<void> {
  const pending = [...activeRequestFinishPromises, ...activeBackgroundTasks];
  if (pending.length === 0) return;

  let timer: NodeJS.Timeout | undefined;
  const drain = Promise.allSettled(pending).then(() => undefined);
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });

  await Promise.race([drain, timeout]);
  if (timer) clearTimeout(timer);
}

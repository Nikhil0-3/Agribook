import type { Request, Response } from 'express';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { logger } from '../config/logger.js';
import { performGracefulShutdown } from '../index.js';
import { errorHandler } from '../middleware/errorHandler.js';
import {
  isMongoClientClosedError,
  isShuttingDown,
  markServerShuttingDown,
  resetShutdownStateForTests,
  trackBackgroundTask,
  trackInFlightRequest
} from './shutdownState.js';

describe('graceful shutdown & MongoClientClosedError handling', () => {
  afterEach(() => {
    resetShutdownStateForTests();
    vi.restoreAllMocks();
  });

  it('stops new work, drains in-flight operations, and closes Mongo client without logging MongoClientClosedError as error', async () => {
    const order: string[] = [];
    let releaseTask!: () => void;
    const inFlightPromise = new Promise<void>((resolve) => {
      releaseTask = resolve;
    });
    trackBackgroundTask(inFlightPromise);

    const fakeServer = {
      closeIdleConnections: vi.fn(() => {
        order.push('closeIdleConnections');
      }),
      close: vi.fn((cb?: (err?: Error) => void) => {
        order.push('server.close');
        cb?.();
      })
    };

    const mongoClosedErr = Object.assign(new Error('MongoClientClosedError: Client was closed'), {
      name: 'MongoClientClosedError'
    });
    const errorSpy = vi.spyOn(logger, 'error');
    const exitSpy = vi.fn();

    const shutdownTask = performGracefulShutdown('SIGTERM', {
      httpServer: fakeServer as unknown as Parameters<typeof performGracefulShutdown>[1] extends infer H
        ? NonNullable<H> extends { httpServer?: infer S }
          ? S
          : never
        : never,
      stopJobs: () => {
        order.push('stopJobs');
      },
      waitForJobs: async () => {
        order.push('waitForJobs');
      },
      closeDb: async () => {
        order.push('closeDb');
        throw mongoClosedErr;
      },
      exit: exitSpy
    });

    // Immediate rejection of new requests while in-flight task is still running
    expect(isShuttingDown()).toBe(true);
    const rejectedHeaders: Record<string, string> = {};
    let rejectedStatus = 0;
    let rejectedBody: unknown;
    const fakeReq = {} as Request;
    const fakeRes = {
      setHeader: (k: string, v: string) => {
        rejectedHeaders[k] = v;
      },
      status: (code: number) => {
        rejectedStatus = code;
        return fakeRes;
      },
      json: (body: unknown) => {
        rejectedBody = body;
        return fakeRes;
      }
    } as unknown as Response;
    const nextSpy = vi.fn();
    trackInFlightRequest(fakeReq, fakeRes, nextSpy);
    expect(nextSpy).not.toHaveBeenCalled();
    expect(rejectedStatus).toBe(503);
    expect(rejectedHeaders.Connection).toBe('close');
    expect((rejectedBody as { error?: { code?: string } })?.error?.code).toBe(
      'SERVER_SHUTTING_DOWN'
    );

    // Database must not close before in-flight work completes
    await new Promise((r) => setTimeout(r, 20));
    expect(order).not.toContain('closeDb');

    releaseTask();
    await shutdownTask;

    expect(order.indexOf('stopJobs')).toBeLessThan(order.indexOf('closeDb'));
    expect(order.indexOf('waitForJobs')).toBeLessThan(order.indexOf('closeDb'));
    expect(exitSpy).toHaveBeenCalledWith(0);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('treats MongoClientClosedError in errorHandler as expected during shutdown without error log', () => {
    markServerShuttingDown();
    const errorSpy = vi.spyOn(logger, 'error');
    const debugSpy = vi.spyOn(logger, 'debug');

    const err = Object.assign(new Error('client was closed'), { name: 'MongoClientClosedError' });
    expect(isMongoClientClosedError(err)).toBe(true);

    let statusCode = 0;
    const res = {
      headersSent: false,
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: vi.fn()
    } as unknown as Response;

    errorHandler(err, {} as Request, res, vi.fn());

    expect(statusCode).toBe(503);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(debugSpy).toHaveBeenCalledTimes(1);
  });
});

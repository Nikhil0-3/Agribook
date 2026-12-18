import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';
import { fail } from '../utils/respond.js';
import { isMongoClientClosedError, isShuttingDown } from '../utils/shutdownState.js';

interface MongoDuplicateError {
  code?: number;
  name?: string;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.length > 0 ? issue.path.join('.') : 'body';
      fields[key] = issue.message;
    }
    fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', fields);
    return;
  }

  if (err instanceof AppError) {
    fail(res, err.statusCode, err.code, err.message, err.fields);
    return;
  }

  const mongoErr = err as MongoDuplicateError;
  if (mongoErr?.name === 'CastError') {
    fail(res, 400, 'INVALID_ID', 'Invalid resource identifier');
    return;
  }
  if (mongoErr?.code === 11000) {
    fail(res, 409, 'CONFLICT', 'Resource already exists');
    return;
  }

  if (isMongoClientClosedError(err)) {
    if (isShuttingDown()) {
      logger.debug({ err }, 'MongoDB client closed during graceful shutdown');
    } else {
      logger.warn({ err }, 'MongoDB client closed while handling request');
    }
    if (!res.headersSent) {
      fail(res, 503, 'SERVICE_UNAVAILABLE', 'Database connection closing');
    }
    return;
  }

  logger.error({ err }, 'Unhandled server error');
  fail(res, 500, 'INTERNAL_ERROR', 'Internal server error');
}

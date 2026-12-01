import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors.js';

/**
 * Ensures req.scope is attached (populated by authenticate).
 */
export function attachScope(req: Request, _res: Response, next: NextFunction): void {
  if (!req.scope) {
    next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    return;
  }
  next();
}

import type { Request } from 'express';
import mongoose, { type FilterQuery, type Model, type Query } from 'mongoose';
import { AppError } from '../utils/errors.js';
import type { RequestScope } from '../types/express.js';

export function getScope(req: Request): RequestScope {
  if (!req.scope) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.scope;
}

export function getFarmFilter(req: Request): Record<string, unknown> {
  const scope = getScope(req);
  if (scope.role === 'superadmin' && !scope.farmId) {
    return {};
  }
  return { farm_id: scope.farmId };
}

export function getAggregateFarmMatch(req: Request): Record<string, unknown> {
  const scope = getScope(req);
  if (scope.role === 'superadmin' && !scope.farmId) {
    return {};
  }
  return {
    farm_id: scope.farmId ? new mongoose.Types.ObjectId(scope.farmId) : null
  };
}

export function resolveWriteFarmId(req: Request): string {
  const scope = getScope(req);
  if (!scope.farmId) {
    throw new AppError(400, 'VALIDATION_FAILED', 'farm_id is required for this operation');
  }
  return scope.farmId;
}

/**
 * Ensures a partner cannot inspect or query a cycle outside their own partnerships.
 * Returns 404 instead of 403 so existence of other partners' cycles is not leaked.
 */
export function assertPartnerCycleAccess(req: Request, cycleId: string): void {
  const scope = getScope(req);
  if (scope.role === 'partner' && !scope.cycleIds.includes(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
}

/**
 * Ensures a partner cannot inspect or query a plot outside their own partnerships.
 * Returns 404 instead of 403 so existence of other plots is not leaked.
 */
export function assertPartnerPlotAccess(req: Request, plotId: string): void {
  const scope = getScope(req);
  if (scope.role === 'partner' && !(scope.plotIds ?? []).includes(plotId)) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }
}

export function scoped<T>(model: Model<T>, req: Request) {
  return model.find(getFarmFilter(req) as FilterQuery<T>);
}

export function scopedOne<T>(
  model: Model<T>,
  req: Request,
  filter: FilterQuery<T> = {}
) {
  return model.findOne({ ...getFarmFilter(req), ...filter } as FilterQuery<T>);
}

export function ownOnly<ResultType, DocType, THelpers, RawDocType>(
  req: Request,
  query: Query<ResultType, DocType, THelpers, RawDocType>,
  mode: 'cycle' | 'cycleSelf' | 'worker' | 'plot' = 'cycle'
): Query<ResultType, DocType, THelpers, RawDocType> {
  const scope = getScope(req);
  if (scope.role === 'partner') {
    if (mode === 'cycleSelf') {
      const existingId = query.getFilter()._id;
      if (existingId) {
        const idStr = String(existingId);
        if (!scope.cycleIds.includes(idStr)) {
          return query.where({ _id: new mongoose.Types.ObjectId() });
        }
        return query;
      }
      return query.where({ _id: { $in: scope.cycleIds } });
    }
    if (mode === 'worker') {
      return query.where({ cycle_id: { $in: scope.cycleIds } });
    }
    if (mode === 'plot') {
      const existingId = query.getFilter()._id;
      if (existingId) {
        const idStr = String(existingId);
        if (!(scope.plotIds ?? []).includes(idStr)) {
          return query.where({ _id: new mongoose.Types.ObjectId() });
        }
        return query;
      }
      return query.where({ _id: { $in: scope.plotIds ?? [] } });
    }
    return query.where({ cycle_id: { $in: scope.cycleIds } });
  }
  if (scope.role === 'worker') {
    return query.where({ worker_id: scope.workerId ?? scope.userId });
  }
  return query;
}

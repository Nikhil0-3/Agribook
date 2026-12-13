import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import Farm from '../db/models/Farm.js';
import CropCycle from '../db/models/CropCycle.js';
import Partnership from '../db/models/Partnership.js';
import AuthSession from '../db/models/AuthSession.js';
import User from '../db/models/User.js';
import { runWithAuditContext } from '../services/auditService.js';
import type { AuthTokenPayload, UserRole } from '../types/express.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { getCapabilitiesForRole, hasCapability, type Capability } from '../utils/permissions.js';

function isAuthTokenPayload(decoded: unknown): decoded is AuthTokenPayload {
  if (!decoded || typeof decoded !== 'object') return false;
  const obj = decoded as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.phone === 'string' &&
    typeof obj.role === 'string'
  );
}

export const authenticate = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    const shareTokenParam =
      req.method === 'GET' && typeof req.query.share_token === 'string'
        ? req.query.share_token.trim()
        : '';

    let token = '';
    let usingShareToken = false;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (shareTokenParam) {
      token = shareTokenParam;
      usingShareToken = true;
    }

    if (!token) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
    }

    let decoded: unknown;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET);
    } catch {
      throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired token');
    }

    if (!isAuthTokenPayload(decoded)) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Invalid token payload');
    }

    if (usingShareToken) {
      const payloadRecord = decoded as unknown as Record<string, unknown>;
      const reqPath = req.originalUrl.split('?')[0] ?? '';
      if (
        payloadRecord.purpose !== 'report_share' ||
        typeof payloadRecord.allowed_path !== 'string' ||
        payloadRecord.allowed_path !== reqPath
      ) {
        throw new AppError(403, 'FORBIDDEN', 'Invalid report share link');
      }
    }

    const user = await User.findById(decoded.id).select('role farm_id is_active').lean();
    if (!user || !user.is_active) {
      throw new AppError(401, 'UNAUTHENTICATED', 'User account not found or inactive');
    }

    const userId = user._id.toString();
    const role = user.role as UserRole;
    const farmId = user.farm_id ? user.farm_id.toString() : null;
    const impersonatedBy =
      typeof decoded.impersonated_by === 'string' && decoded.impersonated_by
        ? decoded.impersonated_by
        : null;
    const impersonationReason =
      impersonatedBy && typeof decoded.impersonation_reason === 'string'
        ? decoded.impersonation_reason
        : null;

    if (impersonatedBy) {
      const impExp =
        typeof decoded.impersonation_expires_at === 'number' ? decoded.impersonation_expires_at : 0;
      if (!impExp || Date.now() > impExp) {
        throw new AppError(
          401,
          'IMPERSONATION_EXPIRED',
          'Support impersonation session expired after 30 minutes'
        );
      }
    }

    const sessionId = typeof decoded.sid === 'string' && decoded.sid ? decoded.sid : null;
    if (sessionId && mongoose.isValidObjectId(sessionId)) {
      const activeSession = await AuthSession.findOne({
        _id: sessionId,
        user_id: userId,
        revoked_at: null,
        expires_at: { $gt: new Date() }
      })
        .select('_id')
        .lean();
      if (!activeSession) {
        throw new AppError(401, 'SESSION_REVOKED', 'This device session has been revoked');
      }
    }

    const capabilities = getCapabilitiesForRole(role);

    const isLogoutRoute = req.method === 'POST' && req.originalUrl.split('?')[0]?.endsWith('/auth/logout');
    if (farmId && role !== 'superadmin' && !impersonatedBy && !isLogoutRoute) {
      const farmDoc = await Farm.findById(farmId).select('is_active').lean();
      if (farmDoc && !farmDoc.is_active) {
        throw new AppError(
          403,
          'FARM_SUSPENDED',
          'Your farm account has been suspended. Please contact your administrator.'
        );
      }
    }

    let partnerIds: string[] = [];
    let partnershipIds: string[] = [];
    let cycleIds: string[] = [];
    let plotIds: string[] = [];

    if (role === 'partner' && farmId) {
      const partnerships = await Partnership.find({
        farm_id: farmId,
        partner_user_id: userId
      })
        .select('_id cycle_id')
        .lean();
      partnershipIds = partnerships.map((p) => p._id.toString());
      cycleIds = partnerships.map((p) => p.cycle_id.toString());
      partnerIds = [userId];

      const plotObjectIds = await CropCycle.distinct('plot_id', {
        farm_id: farmId,
        _id: { $in: cycleIds }
      });
      plotIds = plotObjectIds.map((id) => id.toString());
    } else if ((role === 'owner' || role === 'manager') && farmId) {
      const partnerships = await Partnership.find({ farm_id: farmId, status: 'active' })
        .select('_id partner_user_id cycle_id')
        .lean();
      partnershipIds = partnerships.map((p) => p._id.toString());
      cycleIds = partnerships.map((p) => p.cycle_id.toString());
      partnerIds = Array.from(new Set(partnerships.map((p) => p.partner_user_id.toString())));
    }

    req.scope = {
      userId,
      farmId,
      role,
      capabilities,
      partnerIds,
      partnershipIds,
      cycleIds,
      plotIds,
      workerId: role === 'worker' ? userId : null,
      impersonatedBy,
      impersonationReason,
      sessionId
    };

    runWithAuditContext(
      impersonatedBy,
      () => {
        next();
      },
      impersonationReason
    );
  }
);

export function authorize(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.scope) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
      return;
    }
    if (!roles.includes(req.scope.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
      return;
    }
    next();
  };
}

export function requireCapability(capability: Capability) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.scope) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
      return;
    }
    if (!hasCapability(req.scope.role, capability)) {
      next(new AppError(403, 'FORBIDDEN', `Missing required capability: ${capability}`));
      return;
    }
    next();
  };
}

export function requireCapabilityOrPartner(capability: Capability) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.scope) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
      return;
    }
    if (req.scope.role === 'partner' || hasCapability(req.scope.role, capability)) {
      next();
      return;
    }
    next(new AppError(403, 'FORBIDDEN', `Missing required capability: ${capability}`));
  };
}

export function requireAnyCapability(...capabilities: Capability[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.scope) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
      return;
    }
    const allowed = capabilities.some((cap) => hasCapability(req.scope!.role, cap));
    if (!allowed) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
      return;
    }
    next();
  };
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.scope) {
    next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    return;
  }
  if (!['superadmin', 'owner'].includes(req.scope.role)) {
    next(new AppError(403, 'FORBIDDEN', 'Owner or superadmin access required'));
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.scope) {
    next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    return;
  }
  if (req.scope.role !== 'superadmin') {
    next(new AppError(403, 'FORBIDDEN', 'Super admin access required'));
    return;
  }
  next();
}

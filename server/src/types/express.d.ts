import type { Capability } from '../utils/permissions.js';

export type UserRole = 'superadmin' | 'owner' | 'partner' | 'worker' | 'manager';

export interface RequestScope {
  userId: string;
  farmId: string | null;
  role: UserRole;
  capabilities: Capability[];
  partnerIds: string[];
  partnershipIds: string[];
  cycleIds: string[];
  plotIds: string[];
  workerId: string | null;
  impersonatedBy?: string | null;
  impersonationReason?: string | null;
  sessionId?: string | null;
}

export interface AuthTokenPayload {
  id: string;
  phone: string;
  role: UserRole;
  name: string;
  farm_id: string | null;
  partnership_ids: string[];
  worker_id: string | null;
  sid?: string;
  impersonated_by?: string | null;
  impersonation_reason?: string;
  impersonation_expires_at?: number;
}

declare global {
  namespace Express {
    interface Request {
      scope?: RequestScope;
    }
  }
}

export {};

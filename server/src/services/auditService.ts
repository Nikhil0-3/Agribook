import { AsyncLocalStorage } from 'node:async_hooks';
import AuditLog from '../db/models/AuditLog.js';
import { logger } from '../config/logger.js';

const auditContextStorage = new AsyncLocalStorage<{ impersonatedBy: string | null }>();

export function runWithAuditContext<T>(impersonatedBy: string | null, fn: () => T): T {
  return auditContextStorage.run({ impersonatedBy }, fn);
}

export function getActiveImpersonatorId(): string | null {
  return auditContextStorage.getStore()?.impersonatedBy ?? null;
}

export interface AuditInput {
  farmId: string | null;
  userId: string | null;
  impersonatedBy?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  source?: string;
  ip?: string;
  userAgent?: string;
}

function redactPayload(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const copy = { ...(value as Record<string, unknown>) };
  delete copy.password;
  delete copy.password_hash;
  delete copy.pin;
  delete copy.pin_hash;
  return copy;
}

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    const impersonatedBy = input.impersonatedBy ?? getActiveImpersonatorId() ?? null;
    await AuditLog.create({
      farm_id: input.farmId,
      user_id: input.userId,
      impersonated_by: impersonatedBy,
      action: input.action,
      entity: input.entity,
      entity_id: input.entityId ?? null,
      before: redactPayload(input.before ?? null),
      after: redactPayload(input.after ?? null),
      source: input.source ?? '',
      ip: input.ip ?? '',
      user_agent: input.userAgent ?? ''
    });
  } catch (err) {
    logger.error({ err }, 'Failed to write audit log');
  }
}

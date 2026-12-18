import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';
import AuditLog from '../db/models/AuditLog.js';
import User from '../db/models/User.js';
import { logger } from '../config/logger.js';
import { isMongoClientClosedError, isShuttingDown } from '../utils/shutdownState.js';

export interface LastResetInfo {
  action: 'RESET_PIN' | 'RESET_PASSWORD';
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string;
  at: string;
}

interface AuditContextValue {
  impersonatedBy: string | null;
  impersonationReason: string | null;
}

const auditContextStorage = new AsyncLocalStorage<AuditContextValue>();

export function runWithAuditContext<T>(
  impersonatedBy: string | null,
  fn: () => T,
  impersonationReason: string | null = null
): T {
  return auditContextStorage.run({ impersonatedBy, impersonationReason }, fn);
}

export function getActiveImpersonatorId(): string | null {
  return auditContextStorage.getStore()?.impersonatedBy ?? null;
}

export function getActiveImpersonationReason(): string | null {
  return auditContextStorage.getStore()?.impersonationReason ?? null;
}

export interface AuditInput {
  farmId: string | null;
  userId: string | null;
  impersonatedBy?: string | null;
  impersonationReason?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  source?: string;
  ip?: string;
  userAgent?: string;
  session?: mongoose.ClientSession | null;
  throwOnError?: boolean;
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
    const impersonationReason = impersonatedBy
      ? (input.impersonationReason ?? getActiveImpersonationReason() ?? '')
      : '';
    const docPayload = {
      farm_id: input.farmId,
      user_id: input.userId,
      impersonated_by: impersonatedBy,
      impersonation_reason: impersonationReason,
      action: input.action,
      entity: input.entity,
      entity_id: input.entityId ?? null,
      before: redactPayload(input.before ?? null),
      after: redactPayload(input.after ?? null),
      source: input.source ?? '',
      ip: input.ip ?? '',
      user_agent: input.userAgent ?? ''
    };
    if (input.session) {
      await AuditLog.create([docPayload], { session: input.session });
    } else {
      await AuditLog.create(docPayload);
    }
  } catch (err) {
    if (isMongoClientClosedError(err) && isShuttingDown()) {
      logger.debug({ err }, 'Skipping audit log write during shutdown');
      return;
    }
    logger.error({ err }, 'Failed to write audit log');
    if (input.throwOnError || input.session) {
      throw err;
    }
  }
}

export async function getLastResetByUserIds(
  userIds: readonly string[]
): Promise<Map<string, LastResetInfo>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return new Map();

  const rows = await AuditLog.aggregate<{
    _id: string;
    action: 'RESET_PIN' | 'RESET_PASSWORD';
    user_id: mongoose.Types.ObjectId | null;
    impersonated_by: mongoose.Types.ObjectId | null;
    source: string;
    created_at: Date;
  }>([
    {
      $match: {
        entity: 'users',
        entity_id: { $in: uniqueIds },
        action: { $in: ['RESET_PIN', 'RESET_PASSWORD'] }
      }
    },
    { $sort: { created_at: -1 } },
    {
      $group: {
        _id: '$entity_id',
        action: { $first: '$action' },
        user_id: { $first: '$user_id' },
        impersonated_by: { $first: '$impersonated_by' },
        source: { $first: '$source' },
        created_at: { $first: '$created_at' }
      }
    }
  ]);

  if (rows.length === 0) return new Map();

  const actorIds = Array.from(
    new Set(
      rows
        .map((r) => (r.impersonated_by ?? r.user_id)?.toString())
        .filter((id): id is string => Boolean(id))
    )
  );

  const actors =
    actorIds.length > 0
      ? await User.find({ _id: { $in: actorIds } })
          .select('name role')
          .lean()
      : [];
  const actorMap = new Map(actors.map((a) => [a._id.toString(), a]));

  const result = new Map<string, LastResetInfo>();
  for (const row of rows) {
    const effectiveActorId = (row.impersonated_by ?? row.user_id)?.toString() ?? null;
    const actor = effectiveActorId ? actorMap.get(effectiveActorId) : undefined;
    result.set(row._id, {
      action: row.action,
      actor_id: effectiveActorId,
      actor_name: actor?.name ?? null,
      actor_role: String(actor?.role ?? row.source ?? ''),
      at: new Date(row.created_at).toISOString()
    });
  }
  return result;
}

export function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const raw = typeof val === 'object' ? JSON.stringify(val) : String(val);
  // Mitigate CSV formula injection while preserving plain numeric/date values.
  const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatAuditRowsAsCsv(
  rows: Array<Record<string, unknown>>,
  options: { includeFarmColumn?: boolean } = {}
): string {
  const headers = [
    'timestamp',
    ...(options.includeFarmColumn ? ['farm_name'] : []),
    'action',
    'entity',
    'entity_id',
    'actor_name',
    'actor_role',
    'impersonator_name',
    'impersonation_reason',
    'ip',
    'user_agent',
    'after'
  ];
  const lines = [headers.join(',')];
  for (const row of rows) {
    const cells: unknown[] = [
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? ''),
      ...(options.includeFarmColumn ? [row.farm_name ?? row.farm_id ?? 'Global'] : []),
      row.action,
      row.entity,
      row.entity_id ?? '',
      row.user_name ?? row.user_id ?? 'System',
      row.source ?? '',
      row.impersonator_name ?? row.impersonated_by ?? '',
      row.impersonation_reason ?? '',
      row.ip ?? '',
      row.user_agent ?? '',
      row.after ?? ''
    ];
    lines.push(cells.map((val) => escapeCsvCell(val)).join(','));
  }
  return `${lines.join('\n')}\n`;
}

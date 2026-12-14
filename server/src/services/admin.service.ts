import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { planIdSchema } from '../config/plans.js';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import type { AuthTokenPayload, UserRole } from '../types/express.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { getCapabilitiesForRole } from '../utils/permissions.js';
import { formatAuditRowsAsCsv, getLastResetByUserIds, recordAudit } from './auditService.js';
import { getScope } from '../db/scope.js';
import { getFarmPlanUsage } from './plan.service.js';

export const updateAdminFarmSchema = z.object({
  action: z.enum(['suspend', 'reactivate']).optional(),
  is_active: z.boolean().optional(),
  plan: planIdSchema.optional(),
  reason: z.string().trim().optional().default('')
});

const localizedNamesInputSchema = z.object({
  en: z.string().trim().optional().default(''),
  mr: z.string().trim().optional().default(''),
  hi: z.string().trim().optional().default('')
});

export const cropMasterInputSchema = z.object({
  name: z.string().trim().min(1, 'Crop name is required'),
  names: localizedNamesInputSchema.optional(),
  local_name: z.string().trim().optional(),
  default_mode: z.enum(['batch', 'orchard']).optional().default('batch'),
  sale_unit: z.enum(['kg', 'quintal', 'dozen', 'tonne']).optional().default('kg'),
  is_perennial: z.boolean().optional().default(false),
  typical_days: z.coerce.number().int().positive().optional().default(90)
});

export const categoryMasterInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Category name is required'),
    names: localizedNamesInputSchema.optional(),
    local_name: z.string().trim().optional(),
    group: z.enum([
      'seeds',
      'nutrition',
      'protection',
      'labour',
      'machinery',
      'irrigation',
      'transport',
      'packaging',
      'selling',
      'land',
      'other'
    ]),
    default_bearer: z.enum(['both', 'farmer', 'partner']).optional().default('both'),
    default_farmer_pct: z.coerce.number().min(0).max(100),
    default_partner_pct: z.coerce.number().min(0).max(100),
    is_labour: z.boolean().optional().default(false),
    is_active: z.boolean().optional().default(true),
    sort_order: z.coerce.number().int().optional().default(0)
  })
  .refine((d) => Math.abs(d.default_farmer_pct + d.default_partner_pct - 100) < 0.001, {
    message: 'Farmer and partner percentages must sum to 100',
    path: ['default_partner_pct']
  });

export async function listAdminFarms(req: Request) {
  const { page, limit, skip } = parsePagination(req);
  const filter: Record<string, unknown> = {};

  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  if (status === 'active') filter.is_active = true;
  if (status === 'suspended') filter.is_active = false;

  const district = typeof req.query.district === 'string' ? req.query.district.trim() : '';
  if (district) {
    filter.district = new RegExp(district, 'i');
  }

  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (search) {
    const regex = new RegExp(search, 'i');
    const matchingUsers = await User.find({
      $or: [{ name: regex }, { phone: regex }],
      farm_id: { $ne: null }
    })
      .select('farm_id')
      .lean();
    const userFarmIds = matchingUsers
      .map((u) => u.farm_id)
      .filter((id): id is mongoose.Types.ObjectId => Boolean(id));

    filter.$or = [
      { name: regex },
      { district: regex },
      { village: regex },
      ...(userFarmIds.length > 0 ? [{ _id: { $in: userFarmIds } }] : [])
    ];
  }

  const [farms, total] = await Promise.all([
    Farm.find(filter).sort({ created_at: -1 }).skip(skip).limit(limit).lean(),
    Farm.countDocuments(filter)
  ]);

  if (farms.length === 0) {
    return { items: [], meta: buildMeta(page, limit, total) };
  }

  const farmIds = farms.map((f) => f._id);
  const ownerIds = farms
    .map((f) => f.owner_user_id)
    .filter((id): id is mongoose.Types.ObjectId => Boolean(id));

  const [owners, userCounts, cycleCounts, lastAudits] = await Promise.all([
    ownerIds.length > 0
      ? User.find({ _id: { $in: ownerIds } })
          .select('name phone')
          .lean()
      : [],
    User.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { farm_id: { $in: farmIds } } },
      { $group: { _id: '$farm_id', count: { $sum: 1 } } }
    ]),
    CropCycle.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { farm_id: { $in: farmIds } } },
      { $group: { _id: '$farm_id', count: { $sum: 1 } } }
    ]),
    AuditLog.aggregate<{ _id: mongoose.Types.ObjectId; last_at: Date }>([
      { $match: { farm_id: { $in: farmIds } } },
      { $group: { _id: '$farm_id', last_at: { $max: '$created_at' } } }
    ])
  ]);

  const ownerMap = new Map(owners.map((o) => [o._id.toString(), o]));
  const userCountMap = new Map(userCounts.map((r) => [r._id.toString(), r.count]));
  const cycleCountMap = new Map(cycleCounts.map((r) => [r._id.toString(), r.count]));
  const auditMap = new Map(lastAudits.map((r) => [r._id.toString(), r.last_at]));

  const items = farms.map((f) => {
    const id = f._id.toString();
    const owner = f.owner_user_id ? ownerMap.get(f.owner_user_id.toString()) : undefined;
    return {
      id,
      name: f.name,
      slug: f.slug ?? '',
      district: f.district,
      village: f.village,
      plan: f.plan,
      language: f.language,
      is_active: f.is_active,
      status: f.is_active ? ('active' as const) : ('suspended' as const),
      owner_user_id: f.owner_user_id ? f.owner_user_id.toString() : null,
      owner_name: owner?.name ?? null,
      owner_phone: owner?.phone ?? null,
      users_count: userCountMap.get(id) ?? 0,
      cycles_count: cycleCountMap.get(id) ?? 0,
      last_active_at: auditMap.get(id) ?? f.updated_at ?? f.created_at,
      created_at: f.created_at
    };
  });

  return { items, meta: buildMeta(page, limit, total) };
}

export async function getFarmUsage(farmId: string) {
  if (!mongoose.Types.ObjectId.isValid(farmId)) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }
  const farm = await Farm.findById(farmId).select('_id updated_at created_at').lean();
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const fObj = new mongoose.Types.ObjectId(farmId);
  const [plots, cycles, expenses, users, latestAudit, latestExpense, latestUser] = await Promise.all([
    Plot.countDocuments({ farm_id: fObj }),
    CropCycle.countDocuments({ farm_id: fObj }),
    Expense.countDocuments({ farm_id: fObj, status: { $ne: 'void' } }),
    User.countDocuments({ farm_id: fObj }),
    AuditLog.findOne({ farm_id: fObj }).sort({ created_at: -1 }).select('created_at').lean(),
    Expense.findOne({ farm_id: fObj }).sort({ created_at: -1 }).select('created_at').lean(),
    User.findOne({ farm_id: fObj, last_login_at: { $ne: null } })
      .sort({ last_login_at: -1 })
      .select('last_login_at')
      .lean()
  ]);

  const candidates = [
    latestAudit?.created_at,
    latestExpense?.created_at,
    latestUser?.last_login_at,
    farm.updated_at,
    farm.created_at
  ].filter((d): d is Date => Boolean(d));

  const lastActivity =
    candidates.length > 0
      ? new Date(Math.max(...candidates.map((d) => new Date(d).getTime())))
      : null;

  return {
    farm_id: farmId,
    plots,
    cycles,
    expenses,
    users,
    last_activity: lastActivity
  };
}

export async function getAdminFarmDetail(
  farmId: string,
  options: { page?: string; limit?: string } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(farmId)) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const farm = await Farm.findById(farmId).lean();
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const { page, limit, skip } = parsePagination({
    query: {
      page: options.page,
      limit: options.limit ?? '50'
    }
  } as unknown as Request);

  const [usage, planUsage, users, usersTotal, rawAudits] = await Promise.all([
    getFarmUsage(farmId),
    getFarmPlanUsage(farmId),
    User.find({ farm_id: farm._id })
      .select('-pin_hash -password_hash -refresh_token_hash -otp_hash')
      .sort({ created_at: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments({ farm_id: farm._id }),
    AuditLog.find({ farm_id: farm._id }).sort({ created_at: -1 }).limit(20).lean()
  ]);

  const [enrichedAudits, resetMap] = await Promise.all([
    enrichAuditRows(rawAudits as unknown as Array<Record<string, unknown>>),
    getLastResetByUserIds(users.map((u) => u._id.toString()))
  ]);

  return {
    farm: {
      ...farm,
      id: farm._id.toString(),
      status: farm.is_active ? 'active' : 'suspended'
    },
    usage,
    plan_usage: planUsage,
    users: users.map((u) => {
      const id = u._id.toString();
      return {
        ...u,
        id,
        farm_id: u.farm_id ? u.farm_id.toString() : null,
        must_change_pin: Boolean(u.must_change_pin),
        last_reset: resetMap.get(id) ?? null
      };
    }),
    users_meta: buildMeta(page, limit, usersTotal),
    recent_audits: enrichedAudits
  };
}

export async function searchAdminUsersByPhone(rawPhone: string) {
  const clean = rawPhone.trim();
  if (!clean) {
    return [];
  }
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const users = await User.find({ phone: new RegExp(escaped, 'i') })
    .select('-pin_hash -password_hash -refresh_token_hash -otp_hash')
    .sort({ created_at: -1 })
    .limit(50)
    .lean();

  if (users.length === 0) return [];

  const farmIds = Array.from(
    new Set(
      users
        .map((u) => u.farm_id)
        .filter((fid): fid is mongoose.Types.ObjectId => Boolean(fid))
        .map((fid) => fid.toString())
    )
  );
  const [farms, resetMap] = await Promise.all([
    farmIds.length > 0
      ? Farm.find({ _id: { $in: farmIds } })
          .select('name slug district is_active')
          .lean()
      : [],
    getLastResetByUserIds(users.map((u) => u._id.toString()))
  ]);
  const farmMap = new Map(farms.map((f) => [f._id.toString(), f]));

  return users.map((u) => {
    const id = u._id.toString();
    const fid = u.farm_id ? u.farm_id.toString() : null;
    const farmDoc = fid ? farmMap.get(fid) : undefined;
    return {
      id,
      name: u.name,
      phone: u.phone,
      role: u.role,
      language: u.language,
      is_active: u.is_active,
      must_change_pin: Boolean(u.must_change_pin),
      last_login_at: u.last_login_at ?? null,
      farm_id: fid,
      farm: farmDoc
        ? {
            id: farmDoc._id.toString(),
            name: farmDoc.name,
            slug: farmDoc.slug ?? '',
            district: farmDoc.district ?? '',
            is_active: farmDoc.is_active
          }
        : null,
      last_reset: resetMap.get(id) ?? null
    };
  });
}

export async function updateAdminFarm(
  farmId: string,
  rawInput: unknown,
  actor: { userId: string; ip?: string; userAgent?: string }
) {
  if (!mongoose.Types.ObjectId.isValid(farmId)) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }
  const input = updateAdminFarmSchema.parse(rawInput);
  const farm = await Farm.findById(farmId);
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const before = { is_active: farm.is_active, plan: farm.plan };
  let actionName = 'UPDATE_FARM';

  if (input.action === 'suspend' || input.is_active === false) {
    farm.is_active = false;
    actionName = 'SUSPEND_FARM';
  } else if (input.action === 'reactivate' || input.is_active === true) {
    farm.is_active = true;
    actionName = 'REACTIVATE_FARM';
  }
  if (input.plan !== undefined) {
    farm.plan = input.plan;
    if (actionName === 'UPDATE_FARM') actionName = 'CHANGE_FARM_PLAN';
  }

  await farm.save();

  await recordAudit({
    farmId: farm._id.toString(),
    userId: actor.userId,
    action: actionName,
    entity: 'farms',
    entityId: farm._id.toString(),
    before,
    after: { is_active: farm.is_active, plan: farm.plan, reason: input.reason },
    source: 'superadmin',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return {
    ...farm.toObject(),
    id: farm._id.toString(),
    status: farm.is_active ? 'active' : 'suspended'
  };
}

export async function impersonateUser(
  superadminId: string,
  targetUserId: string,
  input: { reason: string },
  meta: { ip?: string; userAgent?: string } = {}
) {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'A written reason (at least 5 characters) is required to start impersonation',
      { reason: 'Reason must be at least 5 characters' }
    );
  }
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const user = await User.findOne({ _id: targetUserId, is_active: true }).lean();
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'Active user not found');
  }
  if (user.role === 'superadmin') {
    throw new AppError(400, 'VALIDATION_FAILED', 'Cannot impersonate a superadmin account');
  }

  const farmId = user.farm_id ? user.farm_id.toString() : null;
  const role = user.role as UserRole;
  let partnershipIds: string[] = [];
  if (role === 'partner' && farmId) {
    const partnerships = await Partnership.find({ farm_id: farmId, partner_user_id: user._id })
      .select('_id')
      .lean();
    partnershipIds = partnerships.map((p) => p._id.toString());
  }

  const expiresInSeconds = 30 * 60;
  const expiresAtMs = Date.now() + expiresInSeconds * 1000;
  const payload: AuthTokenPayload = {
    id: user._id.toString(),
    phone: user.phone,
    role,
    name: user.name,
    farm_id: farmId,
    partnership_ids: partnershipIds,
    worker_id: role === 'worker' ? user._id.toString() : null,
    impersonated_by: superadminId,
    impersonation_reason: cleanReason,
    impersonation_expires_at: expiresAtMs
  };

  const token = jwt.sign(payload, env.JWT_SECRET, { expiresIn: '30m' });
  const farmDoc = farmId ? await Farm.findById(farmId).lean() : null;
  const farm = farmDoc ? { ...farmDoc, id: farmDoc._id.toString() } : null;
  const capabilities = getCapabilitiesForRole(role);

  await recordAudit({
    farmId,
    userId: user._id.toString(),
    impersonatedBy: superadminId,
    impersonationReason: cleanReason,
    action: 'IMPERSONATE_USER',
    entity: 'users',
    entityId: user._id.toString(),
    after: {
      superadmin_id: superadminId,
      impersonated_user_id: user._id.toString(),
      impersonated_user_name: user.name,
      role,
      farm_id: farmId,
      reason: cleanReason,
      expires_at: new Date(expiresAtMs).toISOString()
    },
    source: 'superadmin',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return {
    token,
    expires_in_seconds: expiresInSeconds,
    expires_at: new Date(expiresAtMs).toISOString(),
    reason: cleanReason,
    impersonated_by: superadminId,
    user: {
      id: user._id.toString(),
      phone: user.phone,
      role,
      name: user.name,
      language: user.language,
      farm_id: farmId,
      must_change_pin: Boolean(user.must_change_pin),
      village: user.village,
      wage_type: user.wage_type,
      daily_rate_paise: user.daily_rate_paise,
      hourly_rate_paise: user.hourly_rate_paise,
      piece_rate_paise: user.piece_rate_paise
    },
    farm,
    capabilities
  };
}

async function enrichAuditRows(rows: Array<Record<string, unknown>>) {
  const farmIds = new Set<string>();
  const userIds = new Set<string>();

  for (const r of rows) {
    if (r.farm_id) farmIds.add(String(r.farm_id));
    if (r.user_id) userIds.add(String(r.user_id));
    if (r.impersonated_by) userIds.add(String(r.impersonated_by));
  }

  const [farms, users] = await Promise.all([
    farmIds.size > 0
      ? Farm.find({ _id: { $in: Array.from(farmIds) } })
          .select('name district')
          .lean()
      : [],
    userIds.size > 0
      ? User.find({ _id: { $in: Array.from(userIds) } })
          .select('name phone role')
          .lean()
      : []
  ]);

  const farmMap = new Map(farms.map((f) => [f._id.toString(), f]));
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  return rows.map((r) => {
    const fid = r.farm_id ? String(r.farm_id) : null;
    const uid = r.user_id ? String(r.user_id) : null;
    const impId = r.impersonated_by ? String(r.impersonated_by) : null;
    const f = fid ? farmMap.get(fid) : undefined;
    const u = uid ? userMap.get(uid) : undefined;
    const imp = impId ? userMap.get(impId) : undefined;

    return {
      ...r,
      id: String(r._id),
      farm_id: fid,
      farm_name: f?.name ?? null,
      user_id: uid,
      user_name: u?.name ?? null,
      user_phone: u?.phone ?? null,
      impersonated_by: impId,
      impersonator_name: imp?.name ?? null
    };
  });
}

function buildAdminAuditFilter(req: Request): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (typeof req.query.farm_id === 'string' && req.query.farm_id.trim()) {
    const fid = req.query.farm_id.trim();
    if (mongoose.Types.ObjectId.isValid(fid)) {
      filter.farm_id = new mongoose.Types.ObjectId(fid);
    }
  }
  const rawActor =
    typeof req.query.user_id === 'string' && req.query.user_id.trim()
      ? req.query.user_id.trim()
      : typeof req.query.actor === 'string' && req.query.actor.trim()
        ? req.query.actor.trim()
        : '';
  if (rawActor && mongoose.Types.ObjectId.isValid(rawActor)) {
    const obj = new mongoose.Types.ObjectId(rawActor);
    filter.$or = [{ user_id: obj }, { impersonated_by: obj }];
  }
  if (typeof req.query.entity === 'string' && req.query.entity.trim()) {
    filter.entity = req.query.entity.trim();
  }
  if (typeof req.query.entity_id === 'string' && req.query.entity_id.trim()) {
    filter.entity_id = req.query.entity_id.trim();
  }
  if (typeof req.query.action === 'string' && req.query.action.trim()) {
    filter.action = new RegExp(req.query.action.trim(), 'i');
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const q = req.query.search.trim();
    const regex = new RegExp(q, 'i');
    filter.$and = [
      ...(Array.isArray(filter.$and) ? filter.$and : []),
      {
        $or: [{ entity_id: q }, { entity_id: regex }, { action: regex }, { entity: regex }]
      }
    ];
  }

  if (req.query.date_from || req.query.date_to) {
    const range: Record<string, Date> = {};
    if (req.query.date_from) range.$gte = parseDateInput(String(req.query.date_from));
    if (req.query.date_to) {
      const end = parseDateInput(String(req.query.date_to));
      end.setUTCHours(23, 59, 59, 999);
      range.$lte = end;
    }
    filter.created_at = range;
  }

  return filter;
}

export async function searchAdminAudit(req: Request) {
  const { page, limit, skip } = parsePagination(req);
  const filter = buildAdminAuditFilter(req);

  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ created_at: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter)
  ]);

  const items = await enrichAuditRows(rows as unknown as Array<Record<string, unknown>>);
  return { items, meta: buildMeta(page, limit, total) };
}

export async function exportAdminAuditCsv(req: Request) {
  const scope = getScope(req);
  const filter = buildAdminAuditFilter(req);
  const rows = await AuditLog.find(filter).sort({ created_at: -1 }).limit(5000).lean();
  const enriched = await enrichAuditRows(rows as unknown as Array<Record<string, unknown>>);
  const csv = formatAuditRowsAsCsv(enriched as Array<Record<string, unknown>>, {
    includeFarmColumn: true
  });

  const fromStr =
    typeof req.query.date_from === 'string' && req.query.date_from.trim()
      ? req.query.date_from.trim()
      : 'all';
  const toStr =
    typeof req.query.date_to === 'string' && req.query.date_to.trim()
      ? req.query.date_to.trim()
      : 'all';
  const filename = `admin-audit-log-${fromStr}-to-${toStr}.csv`;

  await recordAudit({
    farmId: null,
    userId: scope.userId,
    action: 'EXPORT_AUDIT_LOG',
    entity: 'audit_logs',
    entityId: null,
    after: { date_from: fromStr, date_to: toStr, row_count: enriched.length },
    source: scope.role,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return {
    csv,
    filename,
    count: enriched.length
  };
}

export async function getAdminMasters() {
  const [crops, categories] = await Promise.all([
    Crop.find({}).sort({ name: 1 }).lean(),
    ExpenseCategory.find({ farm_id: null }).sort({ sort_order: 1, name: 1 }).lean()
  ]);

  return {
    crops: crops.map((c) => ({ ...c, id: c._id.toString() })),
    categories: categories.map((c) => ({ ...c, id: c._id.toString() }))
  };
}

export async function updateMasterCrop(
  id: string,
  rawInput: unknown,
  actor: { userId: string; ip?: string; userAgent?: string }
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop master not found');
  }
  const input = cropMasterInputSchema.partial().parse(rawInput);
  const crop = await Crop.findById(id);
  if (!crop) {
    throw new AppError(404, 'NOT_FOUND', 'Crop master not found');
  }

  const before = crop.toObject();
  if (input.name !== undefined) crop.name = input.name;
  if (input.names !== undefined || input.local_name !== undefined) {
    const currentNames = crop.names ?? { en: crop.name, mr: '', hi: '' };
    crop.names = {
      en: input.names?.en || input.name || currentNames.en || crop.name,
      mr: input.names?.mr ?? input.local_name ?? currentNames.mr ?? '',
      hi: input.names?.hi ?? currentNames.hi ?? ''
    };
  }
  if (input.default_mode !== undefined) crop.default_mode = input.default_mode;
  if (input.sale_unit !== undefined) crop.sale_unit = input.sale_unit;
  if (input.is_perennial !== undefined) crop.is_perennial = input.is_perennial;
  if (input.typical_days !== undefined) crop.typical_days = input.typical_days;
  await crop.save();

  await recordAudit({
    farmId: null,
    userId: actor.userId,
    action: 'UPDATE_MASTER_CROP',
    entity: 'crops',
    entityId: crop._id.toString(),
    before,
    after: crop.toObject(),
    source: 'superadmin',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...crop.toObject(), id: crop._id.toString() };
}

export async function createMasterCrop(
  rawInput: unknown,
  actor: { userId: string; ip?: string; userAgent?: string }
) {
  const input = cropMasterInputSchema.parse(rawInput);
  const crop = await Crop.create({
    name: input.name,
    names: {
      en: input.names?.en || input.name,
      mr: input.names?.mr ?? input.local_name ?? '',
      hi: input.names?.hi ?? ''
    },
    default_mode: input.default_mode,
    sale_unit: input.sale_unit,
    is_perennial: input.is_perennial,
    typical_days: input.typical_days
  });

  await recordAudit({
    farmId: null,
    userId: actor.userId,
    action: 'CREATE_MASTER_CROP',
    entity: 'crops',
    entityId: crop._id.toString(),
    after: crop.toObject(),
    source: 'superadmin',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...crop.toObject(), id: crop._id.toString() };
}

export async function updateMasterCategory(
  id: string,
  rawInput: unknown,
  actor: { userId: string; ip?: string; userAgent?: string }
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Category master not found');
  }
  const input = z
    .object({
      name: z.string().trim().min(1).optional(),
      names: localizedNamesInputSchema.optional(),
      local_name: z.string().trim().optional(),
      group: z
        .enum([
          'seeds',
          'nutrition',
          'protection',
          'labour',
          'machinery',
          'irrigation',
          'transport',
          'packaging',
          'selling',
          'land',
          'other'
        ])
        .optional(),
      default_bearer: z.enum(['both', 'farmer', 'partner']).optional(),
      default_farmer_pct: z.coerce.number().min(0).max(100).optional(),
      default_partner_pct: z.coerce.number().min(0).max(100).optional(),
      is_labour: z.boolean().optional(),
      is_active: z.boolean().optional(),
      sort_order: z.coerce.number().int().optional()
    })
    .parse(rawInput);

  const cat = await ExpenseCategory.findOne({ _id: id, farm_id: null });
  if (!cat) {
    throw new AppError(404, 'NOT_FOUND', 'Category master not found');
  }

  const nextFarmer = input.default_farmer_pct ?? cat.default_farmer_pct;
  const nextPartner = input.default_partner_pct ?? cat.default_partner_pct;
  if (Math.abs(nextFarmer + nextPartner - 100) > 0.001) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Farmer and partner percentages must sum to 100');
  }

  const before = cat.toObject();
  if (input.name !== undefined) cat.name = input.name;
  if (input.names !== undefined || input.local_name !== undefined) {
    const currentNames = cat.names ?? { en: cat.name, mr: '', hi: '' };
    cat.names = {
      en: input.names?.en || input.name || currentNames.en || cat.name,
      mr: input.names?.mr ?? input.local_name ?? currentNames.mr ?? '',
      hi: input.names?.hi ?? currentNames.hi ?? ''
    };
  }
  if (input.group !== undefined) cat.group = input.group;
  if (input.default_bearer !== undefined) cat.default_bearer = input.default_bearer;
  if (input.default_farmer_pct !== undefined) cat.default_farmer_pct = input.default_farmer_pct;
  if (input.default_partner_pct !== undefined) cat.default_partner_pct = input.default_partner_pct;
  if (input.is_labour !== undefined) cat.is_labour = input.is_labour;
  if (input.is_active !== undefined) cat.is_active = input.is_active;
  if (input.sort_order !== undefined) cat.sort_order = input.sort_order;
  await cat.save();

  await recordAudit({
    farmId: null,
    userId: actor.userId,
    action: 'UPDATE_MASTER_CATEGORY',
    entity: 'expense_categories',
    entityId: cat._id.toString(),
    before,
    after: cat.toObject(),
    source: 'superadmin',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...cat.toObject(), id: cat._id.toString() };
}

export async function createMasterCategory(
  rawInput: unknown,
  actor: { userId: string; ip?: string; userAgent?: string }
) {
  const input = categoryMasterInputSchema.parse(rawInput);
  const cat = await ExpenseCategory.create({
    farm_id: null,
    ...input
  });

  await recordAudit({
    farmId: null,
    userId: actor.userId,
    action: 'CREATE_MASTER_CATEGORY',
    entity: 'expense_categories',
    entityId: cat._id.toString(),
    after: cat.toObject(),
    source: 'superadmin',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...cat.toObject(), id: cat._id.toString() };
}

export async function getPlatformStats() {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    totalFarms,
    activeFarms,
    suspendedFarms,
    totalUsers,
    totalCycles,
    activeCycles,
    activeAuditFarmIds
  ] = await Promise.all([
    Farm.countDocuments({}),
    Farm.countDocuments({ is_active: true }),
    Farm.countDocuments({ is_active: false }),
    User.countDocuments({ role: { $ne: 'superadmin' } }),
    CropCycle.countDocuments({}),
    CropCycle.countDocuments({ status: 'active' }),
    AuditLog.distinct('farm_id', {
      farm_id: { $ne: null },
      created_at: { $gte: sevenDaysAgo }
    })
  ]);

  return {
    total_farms: totalFarms,
    active_farms: activeFarms,
    suspended_farms: suspendedFarms,
    active_farms_last_7_days: activeAuditFarmIds.length,
    total_users: totalUsers,
    total_cycles: totalCycles,
    active_cycles: activeCycles
  };
}

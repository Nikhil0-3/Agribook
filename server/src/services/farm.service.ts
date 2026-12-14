import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import Attendance from '../db/models/Attendance.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Sale from '../db/models/Sale.js';
import SprayLog from '../db/models/SprayLog.js';
import User from '../db/models/User.js';
import UserPlace from '../db/models/UserPlace.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { resolveMaharashtraCoords } from '../db/maharashtraPlaces.js';
import { GLOBAL_EXPENSE_CATEGORIES } from '../db/templates.js';
import { env } from '../config/env.js';
import { planIdSchema } from '../config/plans.js';
import { getFarmFilter, getScope, scoped } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { createXlsxBuffer, type XlsxCellValue } from '../utils/xlsx.js';
import { createZipBuffer } from '../utils/zip.js';
import { escapeCsvCell, formatAuditRowsAsCsv, recordAudit } from './auditService.js';
import { assertOwnerFarmCountLimit, assertPlanLimit } from './plan.service.js';
import {
  mergeFarmReferenceYields,
  recomputeYieldEstimatesForFarm
} from './yieldEstimate.service.js';
import { normalizeYieldCropKey } from '../config/yieldDefaults.js';

export const createFarmSchema = z.object({
  farmName: z.string().trim().min(1, 'Farm name is required'),
  ownerName: z.string().trim().min(1, 'Owner name is required'),
  ownerPhone: z.string().trim().min(4, 'Owner phone is required'),
  district: z.string().trim().optional().default(''),
  village: z.string().trim().optional().default(''),
  taluka: z.string().trim().optional().default(''),
  state: z.string().trim().optional().default(''),
  area_unit: z.enum(['guntha', 'acre', 'hectare']).optional().default('guntha'),
  language: z.enum(['mr', 'hi', 'en']).optional().default('en'),
  plan: planIdSchema.optional().default('free'),
  pin: z.string().trim().regex(/^\d{4}$/, 'PIN must be 4 digits').optional()
});

export type CreateFarmInput = z.infer<typeof createFarmSchema>;

function slugifyFarmName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = crypto.randomInt(1000, 9999);
  return `${base || 'farm'}-${suffix}`;
}

export async function createFarm(
  rawInput: unknown,
  actor?: { userId?: string | null; ip?: string; userAgent?: string }
) {
  const input = createFarmSchema.parse(rawInput);
  await assertOwnerFarmCountLimit(input.ownerPhone);
  const plainPin = input.pin ?? String(crypto.randomInt(1000, 10000));
  const pinHash = await bcrypt.hash(plainPin, 10);

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const farm = new Farm({
      name: input.farmName,
      slug: slugifyFarmName(input.farmName),
      district: input.district,
      village: input.village,
      taluka: input.taluka,
      state: input.state,
      area_unit: input.area_unit,
      language: input.language,
      plan: input.plan,
      is_active: true
    });
    await farm.save({ session });

    const owner = new User({
      farm_id: farm._id,
      name: input.ownerName,
      phone: input.ownerPhone,
      role: 'owner',
      pin_hash: pinHash,
      language: input.language,
      is_active: true,
      ...(actor?.userId ? { created_by: actor.userId } : {})
    });
    await owner.save({ session });

    farm.set('owner_user_id', owner._id);
    await farm.save({ session });

    const globalTemplates = await ExpenseCategory.find({ farm_id: null, is_active: true })
      .sort({ sort_order: 1 })
      .session(session)
      .lean();

    const templates =
      globalTemplates.length > 0
        ? globalTemplates.map((cat) => ({
            name: cat.name,
            names: {
              en: cat.names?.en || cat.name,
              mr: cat.names?.mr || '',
              hi: cat.names?.hi || ''
            },
            group: cat.group,
            default_bearer: cat.default_bearer,
            default_farmer_pct: cat.default_farmer_pct,
            default_partner_pct: cat.default_partner_pct,
            is_labour: cat.is_labour,
            is_establishment: Boolean(cat.is_establishment),
            sort_order: cat.sort_order
          }))
        : GLOBAL_EXPENSE_CATEGORIES;

    const categoryDocs = templates.map((tpl) => ({
      farm_id: farm._id,
      name: tpl.name,
      names: tpl.names,
      group: tpl.group,
      default_bearer: tpl.default_bearer,
      default_farmer_pct: tpl.default_farmer_pct,
      default_partner_pct: tpl.default_partner_pct,
      is_labour: tpl.is_labour,
      is_establishment: Boolean(tpl.is_establishment),
      is_active: true,
      sort_order: tpl.sort_order
    }));

    const createdCategories = await ExpenseCategory.insertMany(categoryDocs, {
      session,
      ordered: true
    });

    const defaultCoords = resolveMaharashtraCoords(input.village, input.district);
    await UserPlace.create(
      [
        {
          user_id: owner._id,
          label: defaultCoords.label,
          lat: defaultCoords.lat,
          lng: defaultCoords.lng,
          is_default: true,
          sort_order: 0
        }
      ],
      { session }
    );

    await session.commitTransaction();

    await recordAudit({
      farmId: farm._id.toString(),
      userId: actor?.userId ?? owner._id.toString(),
      action: 'CREATE_FARM',
      entity: 'farms',
      entityId: farm._id.toString(),
      after: {
        farm_name: farm.name,
        owner_id: owner._id.toString(),
        owner_phone: owner.phone,
        plan: farm.plan,
        categories_created: createdCategories.length
      },
      source: 'superadmin',
      ip: actor?.ip,
      userAgent: actor?.userAgent
    });

    return {
      farm: serializeFarm(farm.toObject() as unknown as Record<string, unknown>),
      owner: {
        id: owner._id.toString(),
        name: owner.name,
        phone: owner.phone,
        role: owner.role,
        language: owner.language
      },
      credentials: {
        phone: owner.phone,
        pin: plainPin,
        farm_slug: farm.slug
      },
      categories_created: createdCategories.length
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export interface FarmUpdateInput {
  name?: string;
  village?: string;
  district?: string;
  area_unit?: 'guntha' | 'acre' | 'hectare';
  language?: 'mr' | 'hi' | 'en';
  settings?: {
    day_hours?: number;
    overtime_multiplier?: number;
    labour_advance_limit_paise?: number;
    transport_as_deduction?: boolean;
    worker_self_mark?: boolean;
    mandi_transport_paise_per_qtl_km?: number;
    road_distance_factor?: number;
    orchard_year_start_month?: number;
    expense_approval_threshold_paise?: number;
    reference_yields?: Array<{ crop_key: string; yield_kg_per_acre: number }>;
  };
}

function serializeFarm(farm: Record<string, unknown>) {
  const settings = (farm.settings as Record<string, unknown> | undefined) ?? {};
  const mergedRef = mergeFarmReferenceYields(
    settings.reference_yields as Array<{ crop_key: string; yield_kg_per_acre: number }> | undefined
  );
  return {
    ...farm,
    id: String(farm._id),
    reference_yield_rows: mergedRef.rows,
    reference_yield_disclaimer: mergedRef.disclaimer
  };
}

export async function getCurrentFarm(req: Request) {
  const scope = getScope(req);
  if (!scope.farmId) {
    throw new AppError(404, 'NOT_FOUND', 'No farm associated with current user');
  }

  const farm = await Farm.findById(scope.farmId).lean();
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  return serializeFarm(farm as unknown as Record<string, unknown>);
}

export async function updateCurrentFarm(req: Request, input: FarmUpdateInput) {
  const scope = getScope(req);
  if (!scope.farmId) {
    throw new AppError(404, 'NOT_FOUND', 'No farm associated with current user');
  }

  const farm = await Farm.findById(scope.farmId);
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  if (input.name !== undefined) farm.name = input.name;
  if (input.village !== undefined) farm.village = input.village;
  if (input.district !== undefined) farm.district = input.district;
  if (input.area_unit !== undefined) farm.area_unit = input.area_unit;
  if (input.language !== undefined) farm.language = input.language;
  if (input.settings) {
    const currentSettings = farm.settings ?? {
      day_hours: 8,
      overtime_multiplier: 1.5,
      labour_advance_limit_paise: 500000,
      transport_as_deduction: false,
      worker_self_mark: false,
      mandi_transport_paise_per_qtl_km: 300,
      road_distance_factor: 1.3,
      orchard_year_start_month: 4,
      expense_approval_threshold_paise: 1000000
    };
    if (input.settings.day_hours !== undefined) {
      currentSettings.day_hours = input.settings.day_hours;
    }
    if (input.settings.overtime_multiplier !== undefined) {
      currentSettings.overtime_multiplier = input.settings.overtime_multiplier;
    }
    if (input.settings.labour_advance_limit_paise !== undefined) {
      currentSettings.labour_advance_limit_paise = input.settings.labour_advance_limit_paise;
    }
    if (input.settings.transport_as_deduction !== undefined) {
      currentSettings.transport_as_deduction = input.settings.transport_as_deduction;
    }
    if (input.settings.worker_self_mark !== undefined) {
      currentSettings.worker_self_mark = input.settings.worker_self_mark;
    }
    if (input.settings.mandi_transport_paise_per_qtl_km !== undefined) {
      currentSettings.mandi_transport_paise_per_qtl_km = input.settings.mandi_transport_paise_per_qtl_km;
    }
    if (input.settings.road_distance_factor !== undefined) {
      currentSettings.road_distance_factor = input.settings.road_distance_factor;
    }
    if (input.settings.orchard_year_start_month !== undefined) {
      currentSettings.orchard_year_start_month = input.settings.orchard_year_start_month;
    }
    if (input.settings.expense_approval_threshold_paise !== undefined) {
      currentSettings.expense_approval_threshold_paise =
        input.settings.expense_approval_threshold_paise;
    }
    farm.settings = currentSettings;
    if (input.settings.reference_yields !== undefined) {
      const deduped = new Map<string, number>();
      for (const item of input.settings.reference_yields) {
        const key = normalizeYieldCropKey(item.crop_key);
        if (!key) continue;
        const val = Math.round(Number(item.yield_kg_per_acre));
        if (Number.isFinite(val) && val > 0) {
          deduped.set(key, val);
        }
      }
      farm.set(
        'settings.reference_yields',
        Array.from(deduped.entries()).map(([crop_key, yield_kg_per_acre]) => ({
          crop_key,
          yield_kg_per_acre
        }))
      );
    }
  }

  await farm.save();
  if (input.settings?.reference_yields !== undefined && scope.farmId) {
    await recomputeYieldEstimatesForFarm(scope.farmId);
  }
  return serializeFarm(farm.toObject() as unknown as Record<string, unknown>);
}

function normalizeExportValue(val: unknown): unknown {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString();
  if (val instanceof mongoose.Types.ObjectId) return val.toString();
  if (Array.isArray(val)) return val.map((item) => normalizeExportValue(item));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k === '__v') continue;
      out[k] = normalizeExportValue(v);
    }
    return out;
  }
  return val;
}

function serializeExportRecords(docs: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return docs.map((doc) => {
    const normalized = normalizeExportValue(doc) as Record<string, unknown>;
    return {
      id: String(doc._id ?? ''),
      ...normalized
    };
  });
}

function recordsToCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) {
    return 'id,farm_id\n';
  }
  const keySet = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      keySet.add(k);
    }
  }
  const headers = Array.from(keySet);
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function rowsToSheetGrid(rows: Array<Record<string, unknown>>): XlsxCellValue[][] {
  if (rows.length === 0) {
    return [['id', 'farm_id']];
  }
  const keySet = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      keySet.add(k);
    }
  }
  const headers = Array.from(keySet);
  const grid: XlsxCellValue[][] = [headers];
  for (const row of rows) {
    grid.push(
      headers.map((h) => {
        const val = row[h];
        if (val === null || val === undefined) return '';
        if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') {
          return val;
        }
        return JSON.stringify(val);
      })
    );
  }
  return grid;
}

export async function exportCurrentFarmArchive(
  req: Request,
  format: 'json' | 'csv' | 'xlsx'
) {
  const scope = getScope(req);
  if (!scope.farmId) {
    throw new AppError(404, 'NOT_FOUND', 'No farm associated with current user');
  }

  const farm = await Farm.findById(scope.farmId).select('name slug').lean();
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  await assertPlanLimit({ farmId: scope.farmId, limitName: 'exports' });

  const [
    expensesRaw,
    salesRaw,
    attendanceRaw,
    workerPaymentsRaw,
    ledgerRaw,
    spraysRaw,
    cyclesRaw,
    auditRaw
  ] = await Promise.all([
    scoped(Expense, req).find({}).sort({ expense_date: 1, _id: 1 }).lean(),
    scoped(Sale, req).find({}).sort({ sale_date: 1, _id: 1 }).lean(),
    scoped(Attendance, req).find({}).sort({ work_date: 1, _id: 1 }).lean(),
    scoped(WorkerPayment, req).find({}).sort({ payment_date: 1, _id: 1 }).lean(),
    scoped(PartnerLedger, req).find({}).sort({ entry_date: 1, _id: 1 }).lean(),
    scoped(SprayLog, req).find({}).sort({ applied_on: 1, _id: 1 }).lean(),
    scoped(CropCycle, req).find({}).sort({ planting_date: 1, _id: 1 }).lean(),
    scoped(AuditLog, req).find({}).sort({ created_at: -1, _id: -1 }).limit(5000).lean()
  ]);

  const datasets: Array<{ key: string; rows: Array<Record<string, unknown>> }> = [
    { key: 'expenses', rows: serializeExportRecords(expensesRaw as unknown as Array<Record<string, unknown>>) },
    { key: 'sales', rows: serializeExportRecords(salesRaw as unknown as Array<Record<string, unknown>>) },
    { key: 'attendance', rows: serializeExportRecords(attendanceRaw as unknown as Array<Record<string, unknown>>) },
    {
      key: 'worker_payments',
      rows: serializeExportRecords(workerPaymentsRaw as unknown as Array<Record<string, unknown>>)
    },
    {
      key: 'ledger_entries',
      rows: serializeExportRecords(ledgerRaw as unknown as Array<Record<string, unknown>>)
    },
    { key: 'sprays', rows: serializeExportRecords(spraysRaw as unknown as Array<Record<string, unknown>>) },
    { key: 'cycles', rows: serializeExportRecords(cyclesRaw as unknown as Array<Record<string, unknown>>) }
  ];
  const auditRows = serializeExportRecords(auditRaw as unknown as Array<Record<string, unknown>>);

  const counts = {
    expenses: datasets[0]?.rows.length ?? 0,
    sales: datasets[1]?.rows.length ?? 0,
    attendance: datasets[2]?.rows.length ?? 0,
    worker_payments: datasets[3]?.rows.length ?? 0,
    ledger_entries: datasets[4]?.rows.length ?? 0,
    sprays: datasets[5]?.rows.length ?? 0,
    cycles: datasets[6]?.rows.length ?? 0,
    audit: auditRows.length
  };
  const totalRecords = Object.values(counts).reduce((sum, n) => sum + n, 0);

  const safeSlug = (farm.slug || 'farm').replace(/[^a-zA-Z0-9_-]/g, '-');
  const todayStr = new Date().toISOString().slice(0, 10);

  let buffer: Buffer;
  let filename: string;
  let contentType: string;

  if (format === 'xlsx') {
    buffer = createXlsxBuffer([
      ...datasets.map((d) => ({ name: d.key, rows: rowsToSheetGrid(d.rows) })),
      { name: 'audit', rows: rowsToSheetGrid(auditRows) }
    ]);
    filename = `farm-export-${safeSlug}-${todayStr}.xlsx`;
    contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else {
    const entries = [
      ...datasets.map((d) => ({
        name: `${d.key}.${format}`,
        data: format === 'csv' ? recordsToCsv(d.rows) : `${JSON.stringify(d.rows, null, 2)}\n`
      })),
      {
        name: 'audit.json',
        data: `${JSON.stringify(auditRows, null, 2)}\n`
      }
    ];
    buffer = createZipBuffer(entries);
    filename = `farm-export-${safeSlug}-${format}-${todayStr}.zip`;
    contentType = 'application/zip';
  }

  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    action: 'EXPORT_FARM_DATA',
    entity: 'farms',
    entityId: scope.farmId,
    after: {
      format,
      filename,
      counts,
      total_records: totalRecords
    },
    source: 'farmer',
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return {
    buffer,
    filename,
    contentType,
    counts,
    total_records: totalRecords
  };
}

function buildFarmAuditFilter(req: Request): Record<string, unknown> {
  const filter: Record<string, unknown> = { ...getFarmFilter(req) };
  const rawActor =
    typeof req.query.user_id === 'string' && req.query.user_id.trim()
      ? req.query.user_id.trim()
      : typeof req.query.actor === 'string' && req.query.actor.trim()
        ? req.query.actor.trim()
        : '';
  if (rawActor) {
    if (mongoose.Types.ObjectId.isValid(rawActor)) {
      const obj = new mongoose.Types.ObjectId(rawActor);
      filter.$or = [{ user_id: obj }, { impersonated_by: obj }];
    }
  }
  if (typeof req.query.entity === 'string' && req.query.entity.trim()) {
    filter.entity = req.query.entity.trim();
  }
  if (typeof req.query.action === 'string' && req.query.action.trim()) {
    filter.action = new RegExp(req.query.action.trim(), 'i');
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const q = req.query.search.trim();
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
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

async function enrichFarmAuditRows(rows: Array<Record<string, unknown>>) {
  const userIds = new Set<string>();
  for (const r of rows) {
    if (r.user_id) userIds.add(String(r.user_id));
    if (r.impersonated_by) userIds.add(String(r.impersonated_by));
  }
  const users =
    userIds.size > 0
      ? await User.find({ _id: { $in: Array.from(userIds) } })
          .select('name phone role')
          .lean()
      : [];
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  return rows.map((r) => {
    const uid = r.user_id ? String(r.user_id) : null;
    const impId = r.impersonated_by ? String(r.impersonated_by) : null;
    const u = uid ? userMap.get(uid) : undefined;
    const imp = impId ? userMap.get(impId) : undefined;
    return {
      ...r,
      id: String(r._id),
      farm_id: r.farm_id ? String(r.farm_id) : null,
      user_id: uid,
      user_name: u?.name ?? null,
      user_phone: u?.phone ?? null,
      impersonated_by: impId,
      impersonator_name: imp?.name ?? null
    };
  });
}

export async function searchFarmAudit(req: Request) {
  const { page, limit, skip } = parsePagination(req);
  const filter = buildFarmAuditFilter(req);

  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ created_at: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter)
  ]);

  const items = await enrichFarmAuditRows(rows as unknown as Array<Record<string, unknown>>);
  return { items, meta: buildMeta(page, limit, total) };
}

export async function exportFarmAuditCsv(req: Request) {
  const scope = getScope(req);
  if (!scope.farmId) {
    throw new AppError(404, 'NOT_FOUND', 'No farm associated with current user');
  }
  const filter = buildFarmAuditFilter(req);
  const rows = await AuditLog.find(filter).sort({ created_at: -1 }).limit(5000).lean();
  const enriched = await enrichFarmAuditRows(rows as unknown as Array<Record<string, unknown>>);
  const csv = formatAuditRowsAsCsv(enriched as Array<Record<string, unknown>>);

  const fromStr = typeof req.query.date_from === 'string' && req.query.date_from.trim() ? req.query.date_from.trim() : 'all';
  const toStr = typeof req.query.date_to === 'string' && req.query.date_to.trim() ? req.query.date_to.trim() : 'all';
  const filename = `audit-log-${fromStr}-to-${toStr}.csv`;

  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    action: 'EXPORT_AUDIT_LOG',
    entity: 'audit_logs',
    entityId: scope.farmId,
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

function hashResearchId(salt: string, rawId: unknown): string {
  const str = rawId ? String(rawId) : 'none';
  return crypto.createHash('sha256').update(`${salt}:${str}`, 'utf8').digest('hex').slice(0, 16);
}

export async function exportAnonymisedResearchDataset(req: Request) {
  const scope = getScope(req);
  if (!scope.farmId) {
    throw new AppError(404, 'NOT_FOUND', 'No farm associated with current user');
  }

  const farmFilter = getFarmFilter(req);
  const salt = `${env.JWT_SECRET.slice(0, 8)}:${scope.farmId}`;

  const [farmDoc, cycles, categories, expenses, sales, attendance, payments, auditLogs] =
    await Promise.all([
      Farm.findById(scope.farmId).select('area_unit language created_at').lean(),
      CropCycle.find(farmFilter)
        .select('crop_name season_label mode status planting_date area has_partnership created_at')
        .lean(),
      ExpenseCategory.find(farmFilter).select('group is_labour').lean(),
      Expense.find(farmFilter)
        .select(
          'cycle_id category_id amount_paise farmer_share_paise partner_share_paise status paid_from expense_date is_reversal created_at'
        )
        .lean(),
      Sale.find(farmFilter)
        .select(
          'cycle_id buyer_type grade quantity unit rate_paise gross_paise deductions_total_paise net_paise payment_status sale_date is_reversal created_at'
        )
        .lean(),
      Attendance.find(farmFilter)
        .select('worker_id cycle_id work_date employer_type day_fraction wage_type hours_worked pieces wage_paise overtime_paise status')
        .lean(),
      WorkerPayment.find(farmFilter)
        .select('worker_id payment_date amount_paise payment_type mode status')
        .lean(),
      AuditLog.find(farmFilter)
        .sort({ created_at: -1 })
        .limit(5000)
        .select('action entity user_id source created_at')
        .lean()
    ]);

  const categoryGroupMap = new Map<string, string>(
    categories.map((c) => [c._id.toString(), String(c.group ?? 'other')])
  );

  const anonymised = {
    schema_version: 'agribook-research-v1',
    exported_at: new Date().toISOString(),
    farm_hash: hashResearchId(salt, scope.farmId),
    area_unit: farmDoc?.area_unit ?? 'guntha',
    language: farmDoc?.language ?? 'en',
    cycles: cycles.map((c) => ({
      cycle_hash: hashResearchId(salt, c._id),
      mode: c.mode,
      status: c.status,
      has_partnership: Boolean(c.has_partnership),
      area: c.area ?? 0,
      planting_date: c.planting_date instanceof Date ? c.planting_date.toISOString().slice(0, 10) : null
    })),
    expenses: expenses.map((e) => ({
      cycle_hash: hashResearchId(salt, e.cycle_id),
      category_group: categoryGroupMap.get(String(e.category_id ?? '')) ?? 'other',
      amount_paise: e.amount_paise,
      farmer_share_paise: e.farmer_share_paise ?? e.amount_paise,
      partner_share_paise: e.partner_share_paise ?? 0,
      paid_from: e.paid_from ?? 'cash',
      status: e.status,
      is_reversal: Boolean(e.is_reversal),
      expense_date: e.expense_date instanceof Date ? e.expense_date.toISOString().slice(0, 10) : null
    })),
    sales: sales.map((s) => ({
      cycle_hash: hashResearchId(salt, s.cycle_id),
      buyer_type: s.buyer_type,
      grade: s.grade,
      quantity: s.quantity,
      unit: s.unit,
      rate_paise: s.rate_paise,
      gross_paise: s.gross_paise,
      deductions_total_paise: s.deductions_total_paise ?? 0,
      net_paise: s.net_paise,
      payment_status: s.payment_status,
      is_reversal: Boolean(s.is_reversal),
      sale_date: s.sale_date instanceof Date ? s.sale_date.toISOString().slice(0, 10) : null
    })),
    attendance: attendance.map((a) => ({
      worker_hash: hashResearchId(salt, a.worker_id),
      cycle_hash: hashResearchId(salt, a.cycle_id),
      work_date: a.work_date instanceof Date ? a.work_date.toISOString().slice(0, 10) : null,
      employer_type: a.employer_type,
      day_fraction: a.day_fraction,
      wage_type: a.wage_type,
      wage_paise: a.wage_paise,
      overtime_paise: a.overtime_paise ?? 0,
      status: a.status
    })),
    worker_payments: payments.map((p) => ({
      worker_hash: hashResearchId(salt, p.worker_id),
      payment_date: p.payment_date instanceof Date ? p.payment_date.toISOString().slice(0, 10) : null,
      amount_paise: p.amount_paise,
      payment_type: p.payment_type,
      mode: p.mode,
      status: p.status
    })),
    operations_log: auditLogs.map((log) => ({
      action: log.action,
      entity: log.entity,
      actor_role: log.source ?? 'system',
      actor_hash: log.user_id ? hashResearchId(salt, log.user_id) : 'system',
      created_at: log.created_at instanceof Date ? log.created_at.toISOString() : null
    }))
  };

  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    action: 'RESEARCH_EXPORT',
    entity: 'farms',
    entityId: scope.farmId,
    after: {
      cycles: anonymised.cycles.length,
      expenses: anonymised.expenses.length,
      sales: anonymised.sales.length,
      attendance: anonymised.attendance.length,
      worker_payments: anonymised.worker_payments.length,
      operations_log: anonymised.operations_log.length
    },
    source: scope.role,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return anonymised;
}

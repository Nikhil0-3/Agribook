import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import User from '../db/models/User.js';
import UserPlace from '../db/models/UserPlace.js';
import { resolveMaharashtraCoords } from '../db/maharashtraPlaces.js';
import { GLOBAL_EXPENSE_CATEGORIES } from '../db/templates.js';
import { getScope } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { recordAudit } from './auditService.js';

export const createFarmSchema = z.object({
  farmName: z.string().trim().min(1, 'Farm name is required'),
  ownerName: z.string().trim().min(1, 'Owner name is required'),
  ownerPhone: z.string().trim().min(4, 'Owner phone is required'),
  district: z.string().trim().optional().default(''),
  village: z.string().trim().optional().default(''),
  taluka: z.string().trim().optional().default(''),
  state: z.string().trim().optional().default(''),
  area_unit: z.enum(['guntha', 'acre', 'hectare']).optional().default('guntha'),
  language: z.enum(['mr', 'hi', 'en']).optional().default('mr'),
  plan: z.string().trim().min(1).optional().default('free'),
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
            local_name: cat.local_name,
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
      local_name: tpl.local_name,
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
  };
}

function serializeFarm(farm: Record<string, unknown>) {
  return {
    ...farm,
    id: String(farm._id)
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
      orchard_year_start_month: 4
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
    farm.settings = currentSettings;
  }

  await farm.save();
  return serializeFarm(farm.toObject() as unknown as Record<string, unknown>);
}

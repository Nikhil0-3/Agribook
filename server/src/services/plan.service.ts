import mongoose from 'mongoose';
import { APP_NAME, APP_WHATSAPP_URL } from '../config/brand.js';
import {
  getPlanDefinition,
  normalizePlanId,
  PLANS,
  type PlanId,
  type PlanLimitKey
} from '../config/plans.js';
import Attendance from '../db/models/Attendance.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import PushSubscription from '../db/models/PushSubscription.js';
import Sale from '../db/models/Sale.js';
import SprayLog from '../db/models/SprayLog.js';
import User from '../db/models/User.js';
import { AppError } from '../utils/errors.js';

export interface PlanUsageLimitRow {
  key: PlanLimitKey;
  used: number;
  limit: number | null;
  allowed: boolean;
  plan: PlanId;
}

export interface FarmUsageReport {
  farm_id: string;
  farm_name: string;
  plan: PlanId;
  plan_name: string;
  next_plan: PlanId | null;
  next_plan_name: string | null;
  unlocks: string[];
  downgrade_export_grace: boolean;
  whatsapp_upgrade_url: string;
  limits: PlanUsageLimitRow[];
  counts: {
    farms: number;
    users: number;
    plots: number;
    active_cycles: number;
    photos: number;
    exports: number;
    push_devices: number;
  };
}

const LIMIT_LABELS: Record<PlanLimitKey, string> = {
  farms: 'farms',
  users: 'users',
  plots: 'plots',
  active_cycles: 'active crop cycles',
  photos: 'photos',
  exports: 'data exports',
  push: 'push notifications'
};

export function buildUpgradeWhatsAppUrl(params: {
  farmName?: string;
  planName: string;
  nextPlanName?: string | null;
  limitName?: PlanLimitKey;
}): string {
  const target = params.nextPlanName ?? 'a higher plan';
  const farmPart = params.farmName ? ` for "${params.farmName}"` : '';
  const limitPart = params.limitName
    ? ` (reached ${LIMIT_LABELS[params.limitName]} limit on ${params.planName})`
    : ` (currently on ${params.planName})`;
  const text = `Hi ${APP_NAME}, I would like to upgrade${farmPart} to the ${target} plan${limitPart}.`;
  return `${APP_WHATSAPP_URL}?text=${encodeURIComponent(text)}`;
}

async function hasPaidPlanHistory(farmId: string): Promise<boolean> {
  const paidPlans: PlanId[] = ['starter', 'pro', 'enterprise'];
  const hit = await AuditLog.exists({
    farm_id: new mongoose.Types.ObjectId(farmId),
    action: { $in: ['CREATE_FARM', 'UPDATE_FARM', 'CHANGE_FARM_PLAN'] },
    $or: [{ 'before.plan': { $in: paidPlans } }, { 'after.plan': { $in: paidPlans } }]
  });
  return Boolean(hit);
}

export async function getFarmPlanUsage(farmId: string): Promise<FarmUsageReport> {
  if (!mongoose.Types.ObjectId.isValid(farmId)) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const farmObjectId = new mongoose.Types.ObjectId(farmId);
  const farm = await Farm.findById(farmObjectId)
    .select('name plan owner_user_id is_active')
    .lean();
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const ownerDoc = farm.owner_user_id
    ? await User.findById(farm.owner_user_id).select('phone').lean()
    : null;

  const [
    farmsCountRaw,
    usersCount,
    plotsCount,
    activeCyclesCount,
    expPhotos,
    salePhotos,
    attPhotos,
    sprayPhotos,
    exportsCount,
    pushDevicesCount,
    paidHistory
  ] = await Promise.all([
    ownerDoc?.phone
      ? User.countDocuments({ phone: ownerDoc.phone, role: 'owner', is_active: true })
      : Promise.resolve(1),
    User.countDocuments({ farm_id: farmObjectId, is_active: true }),
    Plot.countDocuments({ farm_id: farmObjectId, is_active: { $ne: false } }),
    CropCycle.countDocuments({ farm_id: farmObjectId, status: 'active' }),
    Expense.countDocuments({
      farm_id: farmObjectId,
      status: { $ne: 'void' },
      bill_photo_url: { $nin: ['', null] }
    }),
    Sale.countDocuments({
      farm_id: farmObjectId,
      status: { $ne: 'void' },
      receipt_photo_url: { $nin: ['', null] }
    }),
    Attendance.countDocuments({
      farm_id: farmObjectId,
      status: { $ne: 'void' },
      photo_url: { $nin: ['', null] }
    }),
    SprayLog.countDocuments({
      farm_id: farmObjectId,
      status: { $ne: 'void' },
      photo_url: { $nin: ['', null] }
    }),
    AuditLog.countDocuments({ farm_id: farmObjectId, action: 'EXPORT_FARM_DATA' }),
    PushSubscription.countDocuments({ farm_id: farmObjectId }),
    hasPaidPlanHistory(farmId)
  ]);

  const planDef = getPlanDefinition(farm.plan);
  const planId = normalizePlanId(farm.plan);
  const nextDef = planDef.next_plan ? PLANS[planDef.next_plan] : null;
  const photosCount = expPhotos + salePhotos + attPhotos + sprayPhotos;
  const farmsCount = Math.max(1, farmsCountRaw);
  const downgradeExportGrace = !planDef.limits.exports && paidHistory;
  const effectiveExportsAllowed = planDef.limits.exports || downgradeExportGrace;

  const limits: PlanUsageLimitRow[] = [
    {
      key: 'farms',
      used: farmsCount,
      limit: planDef.limits.farms,
      allowed: planDef.limits.farms === null || farmsCount <= planDef.limits.farms,
      plan: planId
    },
    {
      key: 'users',
      used: usersCount,
      limit: planDef.limits.users,
      allowed: planDef.limits.users === null || usersCount <= planDef.limits.users,
      plan: planId
    },
    {
      key: 'plots',
      used: plotsCount,
      limit: planDef.limits.plots,
      allowed: planDef.limits.plots === null || plotsCount <= planDef.limits.plots,
      plan: planId
    },
    {
      key: 'active_cycles',
      used: activeCyclesCount,
      limit: planDef.limits.active_cycles,
      allowed:
        planDef.limits.active_cycles === null || activeCyclesCount <= planDef.limits.active_cycles,
      plan: planId
    },
    {
      key: 'photos',
      used: photosCount,
      limit: planDef.limits.photos,
      allowed: planDef.limits.photos === null || photosCount <= planDef.limits.photos,
      plan: planId
    },
    {
      key: 'exports',
      used: exportsCount,
      limit: effectiveExportsAllowed ? null : 0,
      allowed: effectiveExportsAllowed,
      plan: planId
    },
    {
      key: 'push',
      used: pushDevicesCount,
      limit: planDef.limits.push ? null : 0,
      allowed: planDef.limits.push,
      plan: planId
    }
  ];

  return {
    farm_id: farm._id.toString(),
    farm_name: farm.name,
    plan: planId,
    plan_name: planDef.name,
    next_plan: planDef.next_plan,
    next_plan_name: nextDef?.name ?? null,
    unlocks: [...planDef.unlocks],
    downgrade_export_grace: downgradeExportGrace,
    whatsapp_upgrade_url: buildUpgradeWhatsAppUrl({
      farmName: farm.name,
      planName: planDef.name,
      nextPlanName: nextDef?.name ?? null
    }),
    limits,
    counts: {
      farms: farmsCount,
      users: usersCount,
      plots: plotsCount,
      active_cycles: activeCyclesCount,
      photos: photosCount,
      exports: exportsCount,
      push_devices: pushDevicesCount
    }
  };
}

export async function assertPlanLimit(params: {
  farmId: string | null | undefined;
  limitName: PlanLimitKey;
}): Promise<void> {
  if (!params.farmId || !mongoose.Types.ObjectId.isValid(params.farmId)) {
    return;
  }

  const report = await getFarmPlanUsage(params.farmId);
  const row = report.limits.find((item) => item.key === params.limitName);
  if (!row) return;

  const isBlocked =
    params.limitName === 'exports' || params.limitName === 'push'
      ? !row.allowed
      : row.limit !== null && row.used >= row.limit;

  if (!isBlocked) return;

  const nextDef = report.next_plan ? PLANS[report.next_plan] : null;
  const nextLimitVal =
    nextDef && params.limitName !== 'exports' && params.limitName !== 'push'
      ? nextDef.limits[params.limitName]
      : null;

  const whatsappUrl = buildUpgradeWhatsAppUrl({
    farmName: report.farm_name,
    planName: report.plan_name,
    nextPlanName: nextDef?.name ?? null,
    limitName: params.limitName
  });

  const upgradeHint = nextDef
    ? params.limitName === 'exports' || params.limitName === 'push'
      ? `Upgrade to ${nextDef.name} to unlock ${LIMIT_LABELS[params.limitName]}.`
      : `Upgrade to ${nextDef.name} (${
          nextLimitVal === null ? 'unlimited' : nextLimitVal
        } ${LIMIT_LABELS[params.limitName]}) to add more.`
    : 'Contact support to expand your limit.';

  const message =
    params.limitName === 'exports' || params.limitName === 'push'
      ? `Your ${report.plan_name} plan does not include ${LIMIT_LABELS[params.limitName]}. ${upgradeHint}`
      : `Your ${report.plan_name} plan allows up to ${row.limit} ${LIMIT_LABELS[params.limitName]} (${row.used} used). ${upgradeHint}`;

  throw new AppError(402, 'PLAN_LIMIT_REACHED', message, {
    limit_name: params.limitName,
    used: String(row.used),
    limit: row.limit === null ? 'unlimited' : String(row.limit),
    plan: report.plan,
    next_plan: report.next_plan ?? '',
    whatsapp_url: whatsappUrl
  });
}

export async function assertOwnerFarmCountLimit(ownerPhone: string): Promise<void> {
  const cleanPhone = ownerPhone.trim();
  if (!cleanPhone) return;

  const ownerUsers = await User.find({ phone: cleanPhone, role: 'owner', is_active: true })
    .select('farm_id')
    .lean();
  const farmIds = ownerUsers
    .map((u) => u.farm_id)
    .filter((id): id is mongoose.Types.ObjectId => Boolean(id));
  if (farmIds.length === 0) return;

  const farms = await Farm.find({ _id: { $in: farmIds }, is_active: { $ne: false } })
    .select('name plan')
    .lean();
  if (farms.length === 0) return;

  // Use highest active plan held by this owner's farms
  const planPriority: Record<PlanId, number> = {
    free: 0,
    starter: 1,
    pro: 2,
    enterprise: 3
  };
  let bestPlan: PlanId = 'free';
  for (const f of farms) {
    const p = normalizePlanId(f.plan);
    if (planPriority[p] > planPriority[bestPlan]) {
      bestPlan = p;
    }
  }
  const bestDef = PLANS[bestPlan];
  const limit = bestDef.limits.farms;
  if (limit === null || farms.length < limit) {
    return;
  }

  const nextDef = bestDef.next_plan ? PLANS[bestDef.next_plan] : null;
  const whatsappUrl = buildUpgradeWhatsAppUrl({
    farmName: farms[0]?.name,
    planName: bestDef.name,
    nextPlanName: nextDef?.name ?? null,
    limitName: 'farms'
  });

  throw new AppError(
    402,
    'PLAN_LIMIT_REACHED',
    `Your ${bestDef.name} plan allows up to ${limit} farm${limit === 1 ? '' : 's'} (${farms.length} used).${
      nextDef
        ? ` Upgrade to ${nextDef.name} (${nextDef.limits.farms ?? 'unlimited'} farms) to add more.`
        : ''
    }`,
    {
      limit_name: 'farms',
      used: String(farms.length),
      limit: String(limit),
      plan: bestPlan,
      next_plan: bestDef.next_plan ?? '',
      whatsapp_url: whatsappUrl
    }
  );
}

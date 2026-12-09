import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Request } from 'express';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import SprayLog from '../db/models/SprayLog.js';
import User from '../db/models/User.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import { getCapabilitiesForRole } from '../utils/permissions.js';
import { harvestCycle } from './cycle.service.js';
import { createSaleWithLedger } from './sale.service.js';
import {
  computePhiCountdownDays,
  computeSafeHarvestDate,
  createSprayLog,
  toIstCalendarYmd,
  voidSprayLog
} from './spray.service.js';
import { getWeatherAdvisories } from './weather.service.js';

function makeReq(params: { farmId: string; userId: string }): Request {
  return {
    ip: '127.0.0.1',
    get: () => 'vitest',
    scope: {
      userId: params.userId,
      farmId: params.farmId,
      role: 'owner',
      capabilities: getCapabilitiesForRole('owner'),
      partnerIds: [],
      partnershipIds: [],
      cycleIds: [],
      workerId: null,
      impersonatedBy: null
    }
  } as unknown as Request;
}

describe('spray_logs and PHI harvest blocking', () => {
  let farmId = '';
  let ownerId = '';
  let plotId = '';
  let cycleId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: 'Spray PHI Farm',
      village: 'Sangamner',
      district: 'Ahilyanagar'
    });
    farmId = farm._id.toString();

    const owner = await User.create({
      farm_id: farm._id,
      name: 'Spray Owner',
      phone: `98877${Date.now().toString().slice(-5)}`,
      role: 'owner',
      language: 'en'
    });
    ownerId = owner._id.toString();

    const plot = await Plot.create({ farm_id: farm._id, name: 'Spray Plot', area: 2 });
    plotId = plot._id.toString();

    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      planting_date: new Date('2026-09-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-12-20T00:00:00.000Z'),
      status: 'active'
    });
    cycleId = cycle._id.toString();
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        SprayLog.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('computes identical safe_harvest_date in Asia/Kolkata at 00:30 IST and 23:30 IST', async () => {
    const earlyIst = new Date('2026-12-07T00:30:00+05:30'); // 2026-12-06T19:00:00Z in UTC
    const lateIst = new Date('2026-12-07T23:30:00+05:30'); // 2026-12-07T18:00:00Z in UTC

    const safeEarly = computeSafeHarvestDate(earlyIst, 7);
    const safeLate = computeSafeHarvestDate(lateIst, 7);
    const safeEarlyIso = computeSafeHarvestDate('2026-12-07T00:30:00+05:30', 7);
    const safeLateIso = computeSafeHarvestDate('2026-12-07T23:30:00+05:30', 7);
    const safeCalendar = computeSafeHarvestDate('2026-12-07', 7);

    expect(toIstCalendarYmd(safeEarly)).toBe('2026-12-14');
    expect(toIstCalendarYmd(safeLate)).toBe('2026-12-14');
    expect(toIstCalendarYmd(safeEarlyIso)).toBe('2026-12-14');
    expect(toIstCalendarYmd(safeLateIso)).toBe('2026-12-14');
    expect(toIstCalendarYmd(safeCalendar)).toBe('2026-12-14');
    expect(safeEarly.getTime()).toBe(safeLate.getTime());
    expect(safeEarly.getTime()).toBe(safeCalendar.getTime());

    // Countdown on safe date at 00:30 IST must already be 0 (safe)
    expect(computePhiCountdownDays(safeEarly, new Date('2026-12-14T00:30:00+05:30'))).toBe(0);
    // Countdown the night before at 23:30 IST must still be 1 day remaining
    expect(computePhiCountdownDays(safeEarly, new Date('2026-12-13T23:30:00+05:30'))).toBe(1);

    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const earlyCreated = await createSprayLog(
      {
        client_uuid: `spray-ist-early-${Date.now()}`,
        cycle_id: cycleId,
        plot_id: plotId,
        applied_on: '2026-12-07T00:30:00+05:30',
        chemical_name: 'Neem Oil',
        phi_days: 7
      },
      actor
    );
    const lateCreated = await createSprayLog(
      {
        client_uuid: `spray-ist-late-${Date.now()}`,
        cycle_id: cycleId,
        plot_id: plotId,
        applied_on: '2026-12-07T23:30:00+05:30',
        chemical_name: 'Neem Oil',
        phi_days: 7
      },
      actor
    );

    expect(earlyCreated.spray.applied_on).toBe('2026-12-07');
    expect(lateCreated.spray.applied_on).toBe('2026-12-07');
    expect(earlyCreated.spray.safe_harvest_date).toBe('2026-12-14');
    expect(lateCreated.spray.safe_harvest_date).toBe('2026-12-14');

    await Promise.all([
      voidSprayLog(earlyCreated.spray.id, 'Boundary test cleanup', actor),
      voidSprayLog(lateCreated.spray.id, 'Boundary test cleanup', actor)
    ]);
  });

  it('computes safe_harvest_date, blocks harvest with SPRAY_PHI_BLOCKED naming safe date, and unblocks on void', async () => {
    const appliedStr = toIstCalendarYmd(new Date(Date.now() - 2 * 86_400_000));
    const expectedSafeStr = toIstCalendarYmd(computeSafeHarvestDate(appliedStr, 7));
    expect(computePhiCountdownDays(computeSafeHarvestDate(appliedStr, 7))).toBeGreaterThanOrEqual(4);

    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const created = await createSprayLog(
      {
        client_uuid: `spray-${Date.now()}`,
        cycle_id: cycleId,
        plot_id: plotId,
        applied_on: appliedStr,
        chemical_name: 'Abamectin 1.9EC',
        dose: 1.5,
        dose_unit: 'ml/L',
        water_litres: 200,
        phi_days: 7,
        applied_by: 'Ramesh',
        notes: 'Mite control'
      },
      actor
    );

    expect(created.created).toBe(true);
    expect(created.spray.safe_harvest_date).toBe(expectedSafeStr);
    expect(created.spray.is_phi_active).toBe(true);
    expect(created.spray.days_remaining).toBeGreaterThanOrEqual(4);

    const req = makeReq({ farmId, userId: ownerId });
    await expect(harvestCycle(req, cycleId)).rejects.toThrow(
      new RegExp(expectedSafeStr)
    );
    const saleDuringPhi = await createSaleWithLedger(
      {
        cycle_id: cycleId,
        sale_date: new Date().toISOString().slice(0, 10),
        buyer_name: 'APMC Buyer',
        quantity: 100,
        unit: 'kg',
        rate_paise: 2000
      },
      actor
    );
    expect(saleDuringPhi.created).toBe(true);
    expect(saleDuringPhi.phi_warning?.code).toBe('SPRAY_PHI_WARNING');
    expect(saleDuringPhi.phi_warning?.safe_harvest_date).toBe(expectedSafeStr);

    const adv = await getWeatherAdvisories({ userId: ownerId, farmId, cycleId });
    const phiAdv = adv.advisories.find((a) => a.code === 'SPRAY_PHI_BLOCKED');
    expect(phiAdv).toBeDefined();
    expect(phiAdv?.date).toBe(expectedSafeStr);
    expect(phiAdv?.statement).toContain('Abamectin 1.9EC');

    await voidSprayLog(created.spray.id, 'Entered on wrong plot', actor);
    const harvested = await harvestCycle(req, cycleId);
    expect(harvested.id).toBe(cycleId);
    const harvestedDoc = await CropCycle.findById(cycleId).lean();
    expect(harvestedDoc?.status).toBe('harvested');
  });
});

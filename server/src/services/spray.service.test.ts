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

  it('computes safe_harvest_date, blocks harvest with SPRAY_PHI_BLOCKED naming safe date, and unblocks on void', async () => {
    const appliedDate = new Date(Date.now() - 2 * 86_400_000);
    const appliedStr = appliedDate.toISOString().slice(0, 10);
    const expectedSafeStr = computeSafeHarvestDate(appliedStr, 7).toISOString().slice(0, 10);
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
    await expect(
      createSaleWithLedger(
        {
          cycle_id: cycleId,
          sale_date: new Date().toISOString().slice(0, 10),
          buyer_name: 'APMC Buyer',
          quantity: 100,
          unit: 'kg',
          rate_paise: 2000
        },
        actor
      )
    ).rejects.toThrow(new RegExp(expectedSafeStr));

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

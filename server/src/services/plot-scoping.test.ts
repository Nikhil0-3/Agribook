import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import CropCycle, { type CropCycleDoc } from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import Partnership, { type PartnershipDoc } from '../db/models/Partnership.js';
import Plot, { type PlotDoc } from '../db/models/Plot.js';
import User, { type UserDoc } from '../db/models/User.js';
import { assertPartnerPlotAccess } from '../db/scope.js';
import { getPlotById, listPlots } from './plot.service.js';

type HydratedDoc<T> = T & { _id: mongoose.Types.ObjectId };

describe('Partner Plot Scoping & Isolation', () => {
  let farmId: mongoose.Types.ObjectId;
  let ownerUser: HydratedDoc<UserDoc>;
  let partnerUser: HydratedDoc<UserDoc>;
  let plot1: HydratedDoc<PlotDoc>;
  let plot2: HydratedDoc<PlotDoc>;
  let cycle1: HydratedDoc<CropCycleDoc>;
  let partnership1: HydratedDoc<PartnershipDoc>;

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const suffix = Date.now().toString();
    const farm = await Farm.create({
      name: `Plot Scope Farm ${suffix}`,
      slug: `plot-scope-${suffix}`,
      district: 'Nashik',
      is_active: true
    });
    farmId = farm._id;

    const [createdOwner, createdPartner] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Plot Scope Owner',
        phone: `9610${suffix.slice(-6)}`,
        role: 'owner',
        pin_hash: 'hash'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Plot Scope Partner',
        phone: `9620${suffix.slice(-6)}`,
        role: 'partner',
        pin_hash: 'hash'
      })
    ]);
    ownerUser = createdOwner as HydratedDoc<UserDoc>;
    partnerUser = createdPartner as HydratedDoc<UserDoc>;

    const createdPlot1 = await Plot.create({
      farm_id: farm._id,
      name: 'Plot 1 — Partnered Riverbank',
      area: 2,
      area_unit: 'acre'
    });
    plot1 = createdPlot1 as HydratedDoc<PlotDoc>;

    const createdPlot2 = await Plot.create({
      farm_id: farm._id,
      name: 'Plot 2 — Unpartnered Hill',
      area: 3,
      area_unit: 'acre'
    });
    plot2 = createdPlot2 as HydratedDoc<PlotDoc>;

    const createdCycle1 = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot1._id,
      crop_name: 'Tomato',
      status: 'active',
      has_partnership: true
    });
    cycle1 = createdCycle1 as HydratedDoc<CropCycleDoc>;

    const createdPartnership1 = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle1._id,
      partner_user_id: partnerUser._id,
      partner_name: 'Plot Scope Partner',
      revenue_share_pct: 50,
      start_date: new Date(),
      status: 'active'
    });
    partnership1 = createdPartnership1 as HydratedDoc<PartnershipDoc>;
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
  });

  function makeReq(
    role: 'owner' | 'partner',
    user: { _id: mongoose.Types.ObjectId },
    plotIds: string[] = []
  ): Request {
    return {
      query: {},
      scope: {
        userId: user._id.toString(),
        farmId: farmId.toString(),
        role,
        capabilities: ['cycle.read', 'cycle.write'],
        partnerIds: role === 'partner' ? [user._id.toString()] : [],
        partnershipIds: role === 'partner' ? [partnership1._id.toString()] : [],
        cycleIds: role === 'partner' ? [cycle1._id.toString()] : [],
        plotIds: role === 'partner' ? plotIds : [],
        workerId: null
      }
    } as unknown as Request;
  }

  it('owner listPlots returns all plots on the farm', async () => {
    const ownerReq = makeReq('owner', ownerUser);
    const result = await listPlots(ownerReq);
    const plotNames = result.items.map((p) => (p as Record<string, unknown>).name as string);
    expect(plotNames).toContain('Plot 1 — Partnered Riverbank');
    expect(plotNames).toContain('Plot 2 — Unpartnered Hill');
    expect(result.items.length).toBeGreaterThanOrEqual(2);
  });

  it('partner listPlots returns only plots holding their cycles', async () => {
    const partnerReq = makeReq('partner', partnerUser, [plot1._id.toString()]);
    const result = await listPlots(partnerReq);
    expect(result.items).toHaveLength(1);
    const first = result.items[0] as Record<string, unknown> | undefined;
    expect(first?.id).toBe(plot1._id.toString());
    expect(first?.name).toBe('Plot 1 — Partnered Riverbank');
  });

  it('partner opening their own plot by id succeeds', async () => {
    const partnerReq = makeReq('partner', partnerUser, [plot1._id.toString()]);
    const plot = await getPlotById(partnerReq, plot1._id.toString());
    expect(plot.id).toBe(plot1._id.toString());
    expect((plot as Record<string, unknown>).name).toBe('Plot 1 — Partnered Riverbank');
  });

  it('partner opening another plot by id throws 404 NOT_FOUND (never 403 or data leak)', async () => {
    const partnerReq = makeReq('partner', partnerUser, [plot1._id.toString()]);
    await expect(getPlotById(partnerReq, plot2._id.toString())).rejects.toThrowError(
      expect.objectContaining({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Plot not found'
      })
    );
  });

  it('assertPartnerPlotAccess throws 404 for unpartnered plot and passes for partnered plot', () => {
    const partnerReq = makeReq('partner', partnerUser, [plot1._id.toString()]);
    expect(() => assertPartnerPlotAccess(partnerReq, plot1._id.toString())).not.toThrow();
    expect(() => assertPartnerPlotAccess(partnerReq, plot2._id.toString())).toThrowError(
      expect.objectContaining({
        statusCode: 404,
        code: 'NOT_FOUND'
      })
    );
  });
});

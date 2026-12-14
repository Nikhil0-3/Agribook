import type http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import YieldEstimate from '../db/models/YieldEstimate.js';
import { createApp } from '../index.js';
import { runYieldRefreshJob } from '../jobs/yieldRefresh.job.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import { SUPPORTED_JOBS } from './jobRun.service.js';
import {
  buildYieldBasisLines,
  computeYieldEstimateFromSource
} from './yieldEstimate.service.js';

describe('yieldEstimate.service & harvest yield estimates', () => {
  const tag = Date.now().toString();
  let server: http.Server;
  let baseUrl = '';
  let ownerToken = '';
  let farmId = '';
  let tomatoCropId = '';
  let customCropId = '';
  let plotWithHistoryId = '';
  let plotNoHistoryId = '';
  let activeOwnHistoryCycleId = '';
  let activeRefCycleId = '';
  let zeroAreaCycleId = '';

  beforeAll(async () => {
    const dbCfg = getTestDbConfig();
    assertTestDbName(dbCfg.dbName);
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(dbCfg.uri, { dbName: dbCfg.dbName });
    }

    const pinHash = await bcrypt.hash('4829', 10);
    const farm = await Farm.create({
      name: `Yield Test Farm ${tag}`,
      slug: `yield-test-${tag}`,
      plan: 'pro',
      area_unit: 'acre',
      village: 'Narayangaon',
      district: 'Pune',
      language: 'en'
    });
    farmId = farm._id.toString();

    const ownerPhone = `9711${tag.slice(-6)}`;
    await User.create({
      farm_id: farm._id,
      name: 'Balasaheb Pawar',
      phone: ownerPhone,
      role: 'owner',
      pin_hash: pinHash,
      language: 'en',
      is_active: true
    });

    const [tomatoCrop, customCrop, plotHist, plotFresh] = await Promise.all([
      Crop.create({
        name: `TomatoYield_${tag}`,
        names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
        local_name: 'टोमॅटो',
        category: 'vegetable',
        typical_duration_days: 90,
        is_global: false,
        farm_id: farm._id
      }),
      Crop.create({
        name: `DragonfruitYield_${tag}`,
        names: { en: 'Dragonfruit', mr: 'ड्रॅगनफ्रूट', hi: 'ड्रैगनफ्रूट' },
        local_name: 'ड्रॅगनफ्रूट',
        category: 'fruit',
        typical_duration_days: 180,
        is_global: false,
        farm_id: farm._id
      }),
      Plot.create({
        farm_id: farm._id,
        name: 'Hill Plot',
        area: 2,
        area_unit: 'acre',
        ownership: 'owned',
        is_active: true
      }),
      Plot.create({
        farm_id: farm._id,
        name: 'River Plot',
        area: 1.5,
        area_unit: 'acre',
        ownership: 'owned',
        is_active: true
      })
    ]);

    tomatoCropId = tomatoCrop._id.toString();
    customCropId = customCrop._id.toString();
    plotWithHistoryId = plotHist._id.toString();
    plotNoHistoryId = plotFresh._id.toString();

    // Seed 3 closed Tomato cycles on plotHist with 8,000 / 10,000 / 12,000 kg over 2 acres (avg 5,000 kg/acre)
    const closedSpecs = [
      { year: 2022, kg: 8000 },
      { year: 2023, kg: 10000 },
      { year: 2024, kg: 12000 }
    ];
    for (const spec of closedSpecs) {
      const cycle = await CropCycle.create({
        farm_id: farm._id,
        plot_id: plotHist._id,
        crop_id: tomatoCrop._id,
        crop_name: 'Tomato',
        season_label: `Kharif ${spec.year}`,
        area: 2,
        planting_date: new Date(`${spec.year}-06-15T00:00:00Z`),
        harvest_end_date: new Date(`${spec.year}-10-15T00:00:00Z`),
        status: 'settled',
        has_partnership: false,
        settled_at: new Date(`${spec.year}-10-20T00:00:00Z`)
      });
      await Sale.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        date: new Date(`${spec.year}-10-10T00:00:00Z`),
        buyer_name: 'Pune Mandi Buyer',
        buyer_type: 'mandi',
        quantity: spec.kg,
        unit: 'kg',
        rate_paise: 2500,
        gross_paise: spec.kg * 2500,
        net_paise: spec.kg * 2500,
        payment_status: 'paid'
      });
    }

    const app = createApp();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Server address error');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: ownerPhone,
        pin: '4829',
        farmSlug: farm.slug
      })
    });
    const loginJson = (await loginRes.json()) as { data?: { token?: string } };
    ownerToken = loginJson.data?.token ?? '';
    if (!ownerToken) throw new Error('Failed owner login in yieldEstimate test');
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('registers yield-refresh in SUPPORTED_JOBS and computes pure bands cleanly', () => {
    expect(SUPPORTED_JOBS).toContain('yield-refresh');

    const hist = computeYieldEstimateFromSource({
      areaAcres: 2,
      ownHistoryYieldsKgPerAcre: [4000, 5000, 6000],
      referenceYieldKgPerAcre: 10000
    });
    expect(hist.status).toBe('ready');
    expect(hist.source).toBe('own_history');
    expect(hist.yield_kg_per_acre).toBe(5000);
    expect(hist.expected_kg).toBe(10000);
    expect(hist.low_kg).toBe(8500);
    expect(hist.high_kg).toBe(11500);
    expect(hist.low_qtl).toBe(85);
    expect(hist.expected_qtl).toBe(100);
    expect(hist.high_qtl).toBe(115);

    const refOnly = computeYieldEstimateFromSource({
      areaAcres: 1.5,
      ownHistoryYieldsKgPerAcre: [6000], // < 2 closed cycles -> must use reference_table only
      referenceYieldKgPerAcre: 10000
    });
    expect(refOnly.status).toBe('ready');
    expect(refOnly.source).toBe('reference_table');
    expect(refOnly.expected_kg).toBe(15000);
    expect(refOnly.low_kg).toBe(12750);
    expect(refOnly.high_kg).toBe(17250);

    const insufficient = computeYieldEstimateFromSource({
      areaAcres: 0,
      ownHistoryYieldsKgPerAcre: [5000, 5000],
      referenceYieldKgPerAcre: 10000
    });
    expect(insufficient.status).toBe('insufficient_data');
    expect(insufficient.expected_kg).toBe(0);

    const basis = buildYieldBasisLines('own_history', 3);
    expect(basis.en).toBe('An estimate from 3 of your past seasons');
    expect(basis.mr).toContain('३');
    expect(basis.hi).toContain('३');
  });

  it('computes own_history on cycle creation when >= 2 closed cycles exist on the plot', async () => {
    const res = await fetch(`${baseUrl}/api/v1/cycles`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        plot_id: plotWithHistoryId,
        crop_id: tomatoCropId,
        crop_name: 'Tomato',
        mode: 'batch',
        season_label: 'Kharif 2026',
        planting_date: '2026-06-20',
        expected_harvest_date: '2026-09-25',
        area: 2
      })
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { data: { id: string } };
    activeOwnHistoryCycleId = created.data.id;

    const detailRes = await fetch(`${baseUrl}/api/v1/cycles/${activeOwnHistoryCycleId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      data: {
        yield_estimate: {
          status: string;
          source: string;
          history_cycles_count: number;
          area_acres: number;
          low_kg: number;
          expected_kg: number;
          high_kg: number;
          low_qtl: number;
          expected_qtl: number;
          high_qtl: number;
          basis_line: { en: string; mr: string; hi: string };
        };
      };
    };

    expect(detail.data.yield_estimate.status).toBe('ready');
    expect(detail.data.yield_estimate.source).toBe('own_history');
    expect(detail.data.yield_estimate.history_cycles_count).toBe(3);
    expect(detail.data.yield_estimate.expected_kg).toBe(10000);
    expect(detail.data.yield_estimate.low_kg).toBe(8500);
    expect(detail.data.yield_estimate.high_kg).toBe(11500);
    expect(detail.data.yield_estimate.basis_line.en).toBe('An estimate from 3 of your past seasons');
  });

  it('falls back to reference_table when plot has no history and recalculates on reference yield update & area edit', async () => {
    const res = await fetch(`${baseUrl}/api/v1/cycles`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        plot_id: plotNoHistoryId,
        crop_id: tomatoCropId,
        crop_name: 'Tomato',
        mode: 'batch',
        season_label: 'Rabi 2026',
        planting_date: '2026-06-25',
        expected_harvest_date: '2026-09-30',
        area: 1.5
      })
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { data: { id: string } };
    activeRefCycleId = created.data.id;

    const detailRes = await fetch(`${baseUrl}/api/v1/cycles/${activeRefCycleId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    const detail = (await detailRes.json()) as {
      data: {
        yield_estimate: {
          status: string;
          source: string;
          expected_kg: number;
          low_kg: number;
          high_kg: number;
          basis_line: { en: string };
        };
      };
    };
    expect(detail.data.yield_estimate.status).toBe('ready');
    expect(detail.data.yield_estimate.source).toBe('reference_table');
    expect(detail.data.yield_estimate.expected_kg).toBe(15000);
    expect(detail.data.yield_estimate.low_kg).toBe(12750);
    expect(detail.data.yield_estimate.high_kg).toBe(17250);
    expect(detail.data.yield_estimate.basis_line.en).toBe(
      'An estimate from typical yields, not your own farm records.'
    );

    // Update cycle area from 1.5 to 2 -> expected becomes 20000
    const updRes = await fetch(`${baseUrl}/api/v1/cycles/${activeRefCycleId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({ area: 2 })
    });
    expect(updRes.status).toBe(200);

    // Update reference yield in Settings from 10000 -> 12000 -> expected becomes 24000
    const farmUpdRes = await fetch(`${baseUrl}/api/v1/farms/current`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        settings: {
          reference_yields: [{ crop_key: 'tomato', yield_kg_per_acre: 12000 }]
        }
      })
    });
    expect(farmUpdRes.status).toBe(200);
    const farmUpdJson = (await farmUpdRes.json()) as {
      data: {
        reference_yield_rows: Array<{ crop_key: string; yield_kg_per_acre: number; is_default: boolean }>;
      };
    };
    const tomatoRow = farmUpdJson.data.reference_yield_rows.find((r) => r.crop_key === 'tomato');
    expect(tomatoRow?.yield_kg_per_acre).toBe(12000);
    expect(tomatoRow?.is_default).toBe(false);

    const afterDetailRes = await fetch(`${baseUrl}/api/v1/cycles/${activeRefCycleId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    const afterDetail = (await afterDetailRes.json()) as {
      data: { yield_estimate: { expected_kg: number; source: string } };
    };
    expect(afterDetail.data.yield_estimate.expected_kg).toBe(24000);
    expect(afterDetail.data.yield_estimate.source).toBe('reference_table');
  });

  it('returns insufficient_data for unknown crop with no reference or missing area, and never recomputes on GET', async () => {
    const plotZero = await Plot.create({
      farm_id: farmId,
      name: 'Unmeasured Plot',
      area: 0,
      area_unit: 'acre',
      ownership: 'owned',
      is_active: true
    });
    const cycleRes = await fetch(`${baseUrl}/api/v1/cycles`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        plot_id: plotZero._id.toString(),
        crop_id: customCropId,
        crop_name: 'Dragonfruit',
        mode: 'batch',
        season_label: 'Kharif 2026',
        planting_date: '2026-06-28',
        expected_harvest_date: '2026-12-20',
        area: 0
      })
    });
    expect(cycleRes.status).toBe(201);
    const created = (await cycleRes.json()) as { data: { id: string } };
    zeroAreaCycleId = created.data.id;

    const detailRes = await fetch(`${baseUrl}/api/v1/cycles/${zeroAreaCycleId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    const detail = (await detailRes.json()) as {
      data: {
        yield_estimate: { status: string; source: null; expected_kg: number };
      };
    };
    expect(detail.data.yield_estimate.status).toBe('insufficient_data');
    expect(detail.data.yield_estimate.source).toBeNull();
    expect(detail.data.yield_estimate.expected_kg).toBe(0);

    // Verify GET never recomputes by setting a marker timestamp in DB and asserting GET leaves it untouched
    const markerDate = new Date('2026-01-01T00:00:00.000Z');
    await YieldEstimate.updateOne(
      { farm_id: farmId, cycle_id: activeOwnHistoryCycleId },
      { $set: { computed_at: markerDate } }
    );
    const getAgain = await fetch(`${baseUrl}/api/v1/cycles/${activeOwnHistoryCycleId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    const getAgainJson = (await getAgain.json()) as {
      data: { yield_estimate: { computed_at: string } };
    };
    expect(getAgainJson.data.yield_estimate.computed_at).toBe(markerDate.toISOString());

    // Nightly job refreshes all farms cleanly
    const jobRes = await runYieldRefreshJob();
    expect(jobRes.cycles_processed).toBeGreaterThanOrEqual(6);
  });

  it('includes persisted Estimated harvest in bank-income report JSON and PDF', async () => {
    const bankJsonRes = await fetch(`${baseUrl}/api/v1/reports/bank-income?crop_year=2026`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    expect(bankJsonRes.status).toBe(200);
    const bankJson = (await bankJsonRes.json()) as {
      data: {
        cycles: Array<{
          id: string;
          yield_estimate?: { status: string; expected_kg: number; source: string } | null;
        }>;
      };
    };
    const ownRow = bankJson.data.cycles.find((c) => c.id === activeOwnHistoryCycleId);
    expect(ownRow?.yield_estimate?.status).toBe('ready');
    expect(ownRow?.yield_estimate?.source).toBe('own_history');

    const pdfRes = await fetch(`${baseUrl}/api/v1/reports/bank-income.pdf?crop_year=2026&lang=en`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toContain('application/pdf');
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    expect(buf.slice(0, 4).toString('utf8')).toBe('%PDF');
  });
});

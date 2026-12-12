import type { Request } from 'express';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { getCapabilitiesForRole } from '../utils/permissions.js';
import { listCycles, listCycleSeasons } from './cycle.service.js';
import { getDashboardSummary } from './dashboard.service.js';

function makeReq(
  params: { farmId: string; userId: string; query?: Record<string, string> }
): Request {
  return {
    ip: '127.0.0.1',
    query: params.query ?? {},
    get: () => 'vitest',
    scope: {
      userId: params.userId,
      farmId: params.farmId,
      role: 'owner',
      capabilities: getCapabilitiesForRole('owner'),
      partnershipIds: [],
      cycleIds: [],
      workerId: null
    }
  } as unknown as Request;
}

describe('Dashboard and Season Aggregation', () => {
  let tempFarmId: mongoose.Types.ObjectId | null = null;
  let ownerId: string;
  let farmId: string;

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const existingDemoFarm = await Farm.findOne({ slug: 'shivneri-farms' }).lean();
    if (existingDemoFarm) {
      const demoOwner = await User.findOne({ farm_id: existingDemoFarm._id, role: 'owner' }).lean();
      if (demoOwner) {
        farmId = existingDemoFarm._id.toString();
        ownerId = demoOwner._id.toString();
        return;
      }
    }

    // Fallback fixture only if demo seed hasn't been run in this DB
    const farm = await Farm.create({
      name: `Dashboard Test Farm ${Date.now()}`,
      slug: `dash-test-${Date.now()}`,
      district: 'Nashik',
      is_active: true
    });
    tempFarmId = farm._id;
    farmId = farm._id.toString();

    const owner = await User.create({
      farm_id: farm._id,
      name: 'Dash Owner',
      phone: `97${Date.now().toString().slice(-8)}`,
      role: 'owner',
      pin_hash: 'hash'
    });
    ownerId = owner._id.toString();

    const cat = await ExpenseCategory.create({
      farm_id: farm._id,
      name: 'Seeds',
      names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
      group: 'seeds'
    });
    const plot = await Plot.create({ farm_id: farm._id, name: 'Test Plot', area: 1, area_unit: 'acre' });
    const c1 = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'kharif2026',
      planting_date: new Date('2026-06-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      status: 'active'
    });
    const c2 = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Mango',
      mode: 'orchard',
      season_label: 'annual',
      planting_date: new Date('2024-06-01T00:00:00.000Z'),
      status: 'active'
    });

    await Expense.create({
      farm_id: farm._id,
      cycle_id: c1._id,
      plot_id: plot._id,
      category_id: cat._id,
      amount_paise: 4_100_000,
      paid_by_user_id: owner._id,
      expense_date: new Date('2026-06-05T00:00:00.000Z'),
      created_by: owner._id
    });
    await Sale.create({
      farm_id: farm._id,
      cycle_id: c1._id,
      plot_id: plot._id,
      sale_date: new Date('2026-08-18T00:00:00.000Z'),
      quantity: 8000,
      unit: 'kg',
      rate_paise: 2500,
      gross_paise: 20_000_000,
      deductions_total_paise: 0,
      net_paise: 20_000_000,
      received_by_user_id: owner._id,
      created_by: owner._id
    });
    await Expense.create({
      farm_id: farm._id,
      cycle_id: c2._id,
      plot_id: plot._id,
      category_id: cat._id,
      amount_paise: 7_150_000,
      paid_by_user_id: owner._id,
      expense_date: new Date('2026-04-22T00:00:00.000Z'),
      created_by: owner._id
    });
    await Sale.create({
      farm_id: farm._id,
      cycle_id: c2._id,
      plot_id: plot._id,
      sale_date: new Date('2026-04-28T00:00:00.000Z'),
      quantity: 4500,
      unit: 'kg',
      rate_paise: 6500,
      gross_paise: 29_250_000,
      deductions_total_paise: 500_000,
      net_paise: 28_750_000,
      received_by_user_id: owner._id,
      created_by: owner._id
    });
  });

  afterAll(async () => {
    if (tempFarmId) {
      await Promise.all([
        Sale.deleteMany({ farm_id: tempFarmId }),
        Expense.deleteMany({ farm_id: tempFarmId }),
        CropCycle.deleteMany({ farm_id: tempFarmId }),
        Plot.deleteMany({ farm_id: tempFarmId }),
        ExpenseCategory.deleteMany({ farm_id: tempFarmId }),
        User.deleteMany({ farm_id: tempFarmId }),
        Farm.deleteMany({ _id: tempFarmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('dashboard total equals the sum of cycle totals across all seasons and per season', async () => {
    const allCyclesRes = await listCycles(makeReq({ farmId, userId: ownerId, query: { limit: '200' } }));
    const allDash = await getDashboardSummary(makeReq({ farmId, userId: ownerId }));

    const sumCycleExpenses = allCyclesRes.items.reduce((s, c) => s + c.total_expense_paise, 0);
    const sumCycleRevenue = allCyclesRes.items.reduce((s, c) => s + c.total_revenue_paise, 0);
    const sumCycleNet = allCyclesRes.items.reduce((s, c) => s + c.net_paise, 0);

    expect(allDash.summary.total_expenses_paise).toBe(sumCycleExpenses);
    expect(allDash.summary.total_revenue_paise).toBe(sumCycleRevenue);
    expect(allDash.summary.net_profit_paise).toBe(sumCycleNet);
    expect(allDash.expense_by_category.reduce((s, c) => s + c.total_paise, 0)).toBe(sumCycleExpenses);
    expect(allDash.monthly_spend.reduce((s, m) => s + m.total_paise, 0)).toBe(sumCycleExpenses);

    // Tomato cycle in kharif2026: Rs 41,000 expenses, Rs 2,00,000 revenue, Rs 1,59,000 profit
    const kharifDash = await getDashboardSummary(
      makeReq({ farmId, userId: ownerId, query: { season: 'kharif2026' } })
    );
    const kharifCycles = await listCycles(
      makeReq({ farmId, userId: ownerId, query: { season: 'kharif2026', limit: '200' } })
    );
    expect(kharifDash.summary.total_expenses_paise).toBe(
      kharifCycles.items.reduce((s, c) => s + c.total_expense_paise, 0)
    );
    expect(kharifDash.summary.total_revenue_paise).toBe(
      kharifCycles.items.reduce((s, c) => s + c.total_revenue_paise, 0)
    );
    expect(kharifDash.summary.total_expenses_paise).toBe(4_100_000);
    expect(kharifDash.summary.total_revenue_paise).toBe(20_000_000);
    expect(kharifDash.summary.net_profit_paise).toBe(15_900_000);

    // Distinct seasons sorted newest first
    const seasons = await listCycleSeasons(makeReq({ farmId, userId: ownerId }));
    expect(seasons[0]).toBe('kharif2026');
    expect(seasons).toContain('annual');

    // Verify featured cycle profit & cost per kg + obligations + attention structure
    expect(kharifDash.featured_cycle).not.toBeNull();
    expect(kharifDash.featured_cycle?.crop_name).toBe('Tomato');
    expect(kharifDash.featured_cycle?.profit_paise).toBe(15_900_000);
    expect(kharifDash.featured_cycle?.cost_per_kg_paise).toBe(513); // Math.round(4_100_000 / 8000)
    expect(typeof kharifDash.obligations.partner_balance_paise).toBe('number');
    expect(typeof kharifDash.obligations.receivables_paise).toBe('number');
    expect(typeof kharifDash.obligations.workers_due_paise).toBe('number');
    expect(typeof kharifDash.attention.pending_requests_count).toBe('number');
    expect(Array.isArray(kharifDash.attention.phi_blocks)).toBe(true);
    expect(typeof kharifDash.attention.market_status.no_prices_synced_today).toBe('boolean');

    // Empty season returns zero totals cleanly without error
    const emptyDash = await getDashboardSummary(
      makeReq({ farmId, userId: ownerId, query: { season: 'rabi2026' } })
    );
    expect(emptyDash.summary.total_cycles).toBe(0);
    expect(emptyDash.summary.total_expenses_paise).toBe(0);
    expect(emptyDash.summary.total_revenue_paise).toBe(0);
    expect(emptyDash.summary.net_profit_paise).toBe(0);
    expect(emptyDash.summary.cost_per_kg_paise).toBeNull();
  });

  it('tracks onboarding checklist on an empty farm and marks completed once plot, cycle, and expense exist', async () => {
    const emptyFarm = await Farm.create({
      name: `Empty Onboarding Farm ${Date.now()}`,
      district: 'Pune',
      is_active: true
    });
    const emptyOwner = await User.create({
      farm_id: emptyFarm._id,
      name: 'New Farmer',
      phone: `96500${Date.now().toString().slice(-5)}`,
      role: 'owner'
    });
    try {
      const req = makeReq({ farmId: emptyFarm._id.toString(), userId: emptyOwner._id.toString() });
      const d0 = await getDashboardSummary(req);
      expect(d0.onboarding).toEqual({
        plots_count: 0,
        cycles_count: 0,
        expenses_count: 0,
        has_plot: false,
        has_cycle: false,
        has_expense: false,
        completed: false
      });

      const plot = await Plot.create({ farm_id: emptyFarm._id, name: 'Plot 1', area: 1 });
      const c1 = await CropCycle.create({
        farm_id: emptyFarm._id,
        plot_id: plot._id,
        crop_name: 'Tomato',
        mode: 'batch',
        planting_date: new Date('2026-06-01T00:00:00.000Z'),
        expected_harvest_date: new Date('2026-09-01T00:00:00.000Z'),
        status: 'active'
      });
      await CropCycle.create([
        {
          farm_id: emptyFarm._id,
          plot_id: plot._id,
          crop_name: 'Onion',
          mode: 'batch',
          planting_date: new Date('2026-07-01T00:00:00.000Z'),
          expected_harvest_date: new Date('2026-10-01T00:00:00.000Z'),
          status: 'active'
        },
        {
          farm_id: emptyFarm._id,
          plot_id: plot._id,
          crop_name: 'Mango',
          mode: 'orchard',
          planting_date: new Date('2026-08-01T00:00:00.000Z'),
          status: 'active'
        }
      ]);
      const cat = await ExpenseCategory.create({
        farm_id: emptyFarm._id,
        name: 'Seeds',
        group: 'seeds'
      });
      await Expense.create({
        farm_id: emptyFarm._id,
        cycle_id: c1._id,
        plot_id: plot._id,
        category_id: cat._id,
        amount_paise: 10_000,
        paid_by_user_id: emptyOwner._id,
        expense_date: new Date('2026-06-02T00:00:00.000Z'),
        status: 'posted'
      });

      const d1 = await getDashboardSummary(req);
      expect(d1.onboarding).toEqual({
        plots_count: 1,
        cycles_count: 3,
        expenses_count: 1,
        has_plot: true,
        has_cycle: true,
        has_expense: true,
        completed: true
      });
    } finally {
      await Promise.all([
        Expense.deleteMany({ farm_id: emptyFarm._id }),
        ExpenseCategory.deleteMany({ farm_id: emptyFarm._id }),
        CropCycle.deleteMany({ farm_id: emptyFarm._id }),
        Plot.deleteMany({ farm_id: emptyFarm._id }),
        User.deleteMany({ farm_id: emptyFarm._id }),
        Farm.deleteOne({ _id: emptyFarm._id })
      ]);
    }
  });
});

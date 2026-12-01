import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';

describe('database index performance benchmark (5,000 expenses < 200ms)', () => {
  let farmId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);
    await Expense.syncIndexes();

    const suffix = Date.now().toString();
    const farm = await Farm.create({ name: `Perf Farm ${suffix}` });
    farmId = farm._id.toString();

    const [owner, cat, plot] = await Promise.all([
      User.create({ farm_id: farm._id, name: 'Perf Owner', phone: `9099${suffix.slice(-6)}`, role: 'owner' }),
      ExpenseCategory.create({ farm_id: farm._id, name: 'Seeds', group: 'seeds' }),
      Plot.create({ farm_id: farm._id, name: 'Perf Plot', area: 10 })
    ]);
    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      expected_harvest_date: new Date('2026-10-01T00:00:00.000Z')
    });

    const docs = Array.from({ length: 5000 }, (_, i) => ({
      farm_id: farm._id,
      cycle_id: cycle._id,
      plot_id: plot._id,
      category_id: cat._id,
      amount_paise: 10_000 + i,
      paid_by_user_id: owner._id,
      expense_date: new Date(2026, 0, 1 + (i % 180)),
      description: `Expense item ${i}`,
      status: 'posted' as const
    }));
    await Expense.insertMany(docs, { ordered: false });
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        Expense.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('paginates 5,000 expenses with farm_id index sort under 200ms server execution time', async () => {
    const plan = (await Expense.find({ farm_id: farmId, status: { $ne: 'void' } })
      .sort({ expense_date: -1, created_at: -1 })
      .skip(0)
      .limit(20)
      .explain('executionStats')) as unknown as {
      executionStats?: { executionTimeMillis?: number; totalDocsExamined?: number };
    };

    const serverMs = plan.executionStats?.executionTimeMillis ?? 9999;
    const docsExamined = plan.executionStats?.totalDocsExamined ?? 9999;
    expect(serverMs).toBeLessThan(200);
    expect(docsExamined).toBeLessThanOrEqual(25);
  });
});

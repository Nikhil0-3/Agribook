import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import { parseExpenseImportCsv } from './csvImport.service.js';
import { commitExpenseCsvImport, previewExpenseCsvImport } from './expense.service.js';

describe('csvImport & commitExpenseCsvImport (real test DB)', () => {
  const tag = `csv-test-${Date.now()}`;
  let farmId = '';
  let ownerId = '';
  let cycleId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `CSV Test Farm ${tag}`,
      area_unit: 'guntha',
      language: 'en',
      settings: { expense_approval_threshold_paise: 100_000_000 }
    });
    farmId = farm._id.toString();

    const owner = await User.create({
      farm_id: farm._id,
      name: 'CSV Owner',
      phone: `95100${Date.now().toString().slice(-5)}`,
      role: 'owner'
    });
    ownerId = owner._id.toString();
    farm.set('owner_user_id', owner._id);
    await farm.save();

    await Promise.all([
      ExpenseCategory.create({
        farm_id: farm._id,
        name: 'Seeds',
        names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
        group: 'seeds',
        default_bearer: 'farmer',
        default_farmer_pct: 100,
        default_partner_pct: 0
      }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: 'Fertiliser',
        names: { en: 'Fertiliser', mr: 'खते', hi: 'खाद' },
        group: 'nutrition',
        default_bearer: 'farmer',
        default_farmer_pct: 100,
        default_partner_pct: 0
      })
    ]);

    const crop = await Crop.create({ name: `Crop-${tag}`, default_mode: 'batch', sale_unit: 'kg' });
    const plot = await Plot.create({ farm_id: farm._id, name: `Plot ${tag}`, area: 20, area_unit: 'guntha' });
    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'kharif2026',
      planting_date: new Date('2026-06-01T00:00:00.000Z'),
      area: 20,
      has_partnership: false
    });
    cycleId = cycle._id.toString();
  });

  beforeEach(async () => {
    await Expense.deleteMany({ farm_id: farmId });
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        Crop.deleteMany({ name: `Crop-${tag}` }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('clean CSV file imports every row and returns the exact count', async () => {
    const csv = [
      'date,category,amount,paid_by,note',
      '2026-06-10,Seeds,2500,farmer,Nursery tray seeds',
      '2026-06-12,Fertiliser,1800,farmer,NPK basal dose'
    ].join('\n');

    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const result = await commitExpenseCsvImport(csv, cycleId, actor);

    expect(result.imported_count).toBe(2);
    expect(result.total_paise).toBe(430_000);
    expect(result.expense_ids).toHaveLength(2);
    expect(await Expense.countDocuments({ farm_id: farmId, cycle_id: cycleId })).toBe(2);
  });

  it('rejects a row missing a required value and names the failing row number', async () => {
    const csv = [
      'date,category,amount,paid_by,note',
      '2026-06-10,Seeds,2500,farmer,Valid row',
      '2026-06-12,Fertiliser,,farmer,Missing amount on row 3'
    ].join('\n');

    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const preview = await previewExpenseCsvImport(csv, cycleId, actor);
    expect(preview.valid).toBe(false);
    expect(preview.error_count).toBe(1);
    expect(preview.rows[1]?.row_number).toBe(3);

    await expect(commitExpenseCsvImport(csv, cycleId, actor)).rejects.toMatchObject({
      statusCode: 400,
      code: 'CSV_IMPORT_INVALID',
      fields: expect.objectContaining({
        errors: expect.stringContaining('"row":3')
      })
    });
    expect(await Expense.countDocuments({ farm_id: farmId, cycle_id: cycleId })).toBe(0);
  });

  it('skips duplicate rows instead of double-counting them', async () => {
    const csv = [
      'date,category,amount,paid_by,note',
      '2026-06-10,Seeds,2500,farmer,Nursery tray seeds',
      '2026-06-10,Seeds,2500,farmer,Nursery tray seeds'
    ].join('\n');

    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const result = await commitExpenseCsvImport(csv, cycleId, actor);

    expect(result.imported_count).toBe(1);
    expect(result.skipped_duplicates).toBe(1);
    expect(await Expense.countDocuments({ farm_id: farmId, cycle_id: cycleId })).toBe(1);
  });

  it('reports skipped_duplicates count in-batch and does not deduplicate against existing DB rows across separate imports', async () => {
    const csv = [
      'date,category,amount,paid_by,note',
      '2026-06-10,Seeds,2500,farmer,Nursery tray seeds',
      '2026-06-10,Seeds,2500,farmer,Nursery tray seeds',
      '2026-06-10,Seeds,2500,farmer,Nursery tray seeds',
      '2026-06-11,Fertiliser,1200,farmer,Basal dose'
    ].join('\n');

    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const first = await commitExpenseCsvImport(csv, cycleId, actor);

    expect(first.imported_count).toBe(2);
    expect(first.skipped_duplicates).toBe(2);
    expect(first.total_paise).toBe(370000);
    expect(await Expense.countDocuments({ farm_id: farmId, cycle_id: cycleId })).toBe(2);

    // Re-importing the same batch on purpose still inserts the unique rows from that batch
    // and reports only the duplicates within that batch as skipped.
    const second = await commitExpenseCsvImport(csv, cycleId, actor);
    expect(second.imported_count).toBe(2);
    expect(second.skipped_duplicates).toBe(2);
    expect(await Expense.countDocuments({ farm_id: farmId, cycle_id: cycleId })).toBe(4);
  });

  it('header mismatch fails fast and imports nothing (collection remains empty)', async () => {
    const badHeaderCsv = [
      'wrong_date,wrong_col,amount,paid_by',
      '2026-06-10,Seeds,2500,farmer'
    ].join('\n');

    const parsed = parseExpenseImportCsv(badHeaderCsv);
    expect(parsed.headerErrors.length).toBeGreaterThan(0);
    expect(parsed.rows).toHaveLength(0);

    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    await expect(commitExpenseCsvImport(badHeaderCsv, cycleId, actor)).rejects.toMatchObject({
      statusCode: 400,
      code: 'CSV_IMPORT_INVALID'
    });
    expect(await Expense.countDocuments({ farm_id: farmId })).toBe(0);
  });
});

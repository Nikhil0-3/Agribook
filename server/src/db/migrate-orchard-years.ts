import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { resolveCropYear } from '../utils/cropYear.js';
import Expense from './models/Expense.js';
import ExpenseCategory from './models/ExpenseCategory.js';
import Farm from './models/Farm.js';
import Sale from './models/Sale.js';
import { GLOBAL_EXPENSE_CATEGORIES } from './templates.js';

export interface OrchardBackfillReport {
  farms_processed: number;
  global_categories_upserted: number;
  farm_categories_upserted: number;
  expenses_updated: number;
  sales_updated: number;
}

export async function backfillOrchardCropYears(options: { force?: boolean } = {}): Promise<OrchardBackfillReport> {
  const force = Boolean(options.force);
  let globalUpserted = 0;
  let farmUpserted = 0;

  for (const cat of GLOBAL_EXPENSE_CATEGORIES) {
    const { is_establishment, ...rest } = cat;
    const res = await ExpenseCategory.updateOne(
      { farm_id: null, name: cat.name },
      {
        $set: { is_establishment: Boolean(is_establishment) },
        $setOnInsert: { farm_id: null, ...rest, is_active: true }
      },
      { upsert: true }
    );
    globalUpserted += res.upsertedCount;
  }

  const farms = await Farm.find().select('_id settings.orchard_year_start_month').lean();
  const startMonthByFarm = new Map<string, number>();

  for (const farm of farms) {
    const fid = farm._id.toString();
    startMonthByFarm.set(fid, farm.settings?.orchard_year_start_month ?? 4);

    for (const cat of GLOBAL_EXPENSE_CATEGORIES.filter((c) => c.is_establishment)) {
      const insertDoc = {
        farm_id: farm._id,
        name: cat.name,
        local_name: cat.local_name,
        group: cat.group,
        default_bearer: cat.default_bearer,
        default_farmer_pct: cat.default_farmer_pct,
        default_partner_pct: cat.default_partner_pct,
        is_labour: cat.is_labour,
        sort_order: cat.sort_order,
        is_active: true
      };
      const res = await ExpenseCategory.updateOne(
        { farm_id: farm._id, name: cat.name },
        {
          $set: { is_establishment: true },
          $setOnInsert: insertDoc
        },
        { upsert: true }
      );
      farmUpserted += res.upsertedCount;
    }
  }

  const expenseFilter = force ? {} : { $or: [{ crop_year: null }, { crop_year: { $exists: false } }] };
  const expenses = await Expense.find(expenseFilter)
    .select('_id farm_id expense_date crop_year')
    .lean();

  const expenseOps = expenses
    .map((exp) => {
      const startMonth = startMonthByFarm.get(exp.farm_id.toString()) ?? 4;
      const computed = resolveCropYear(exp.expense_date, startMonth);
      if (!force && exp.crop_year === computed) return null;
      return {
        updateOne: {
          filter: { _id: exp._id },
          update: { $set: { crop_year: computed } }
        }
      };
    })
    .filter((op): op is NonNullable<typeof op> => op !== null);

  let expensesUpdated = 0;
  if (expenseOps.length > 0) {
    const res = await Expense.bulkWrite(expenseOps as Parameters<typeof Expense.bulkWrite>[0], {
      ordered: false
    });
    expensesUpdated = res.modifiedCount;
  }

  const saleFilter = force ? {} : { $or: [{ crop_year: null }, { crop_year: { $exists: false } }] };
  const sales = await Sale.find(saleFilter)
    .select('_id farm_id sale_date crop_year')
    .lean();

  const saleOps = sales
    .map((sale) => {
      const startMonth = startMonthByFarm.get(sale.farm_id.toString()) ?? 4;
      const computed = resolveCropYear(sale.sale_date, startMonth);
      if (!force && sale.crop_year === computed) return null;
      return {
        updateOne: {
          filter: { _id: sale._id },
          update: { $set: { crop_year: computed } }
        }
      };
    })
    .filter((op): op is NonNullable<typeof op> => op !== null);

  let salesUpdated = 0;
  if (saleOps.length > 0) {
    const res = await Sale.bulkWrite(saleOps as Parameters<typeof Sale.bulkWrite>[0], {
      ordered: false
    });
    salesUpdated = res.modifiedCount;
  }

  return {
    farms_processed: farms.length,
    global_categories_upserted: globalUpserted,
    farm_categories_upserted: farmUpserted,
    expenses_updated: expensesUpdated,
    sales_updated: salesUpdated
  };
}

async function runCli() {
  const force = process.argv.includes('--force');
  await mongoose.connect(env.MONGODB_URI);
  try {
    const report = await backfillOrchardCropYears({ force });
    logger.info(report, 'Orchard crop_year backfill complete');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  process.argv[1].replace(/\\/g, '/').endsWith('migrate-orchard-years.ts');

if (isEntrypoint) {
  void runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

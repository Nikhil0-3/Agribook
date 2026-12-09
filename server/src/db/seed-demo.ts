import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createExpense } from '../services/expense.service.js';
import { getLedger, recordManualLedgerTransaction } from '../services/ledger.service.js';
import { createSaleWithLedger } from '../services/sale.service.js';
import { createSprayLog, toIstCalendarYmd } from '../services/spray.service.js';
import { resolveMaharashtraCoords } from './maharashtraPlaces.js';
import { searchLocalVillages } from './villageGazetteer.js';
import Attendance from './models/Attendance.js';
import AuditLog from './models/AuditLog.js';
import ChangeRequest from './models/ChangeRequest.js';
import Crop from './models/Crop.js';
import CropCycle from './models/CropCycle.js';
import Expense from './models/Expense.js';
import ExpenseAllocation from './models/ExpenseAllocation.js';
import ExpenseCategory from './models/ExpenseCategory.js';
import Farm from './models/Farm.js';
import Notification from './models/Notification.js';
import PartnerLedger from './models/PartnerLedger.js';
import Partnership from './models/Partnership.js';
import Plot from './models/Plot.js';
import Receipt from './models/Receipt.js';
import Sale from './models/Sale.js';
import SplitRule from './models/SplitRule.js';
import SprayLog from './models/SprayLog.js';
import User from './models/User.js';
import UserPlace from './models/UserPlace.js';
import WorkerPayment from './models/WorkerPayment.js';
import { CROP_MASTER, GLOBAL_EXPENSE_CATEGORIES } from './templates.js';

const DEMO_FARM_NAME = 'Shivneri Farms';
const DEMO_SLUG = 'shivneri-farms';

/**
 * Option 2 (Scoped recreate):
 * Deletes any existing "Shivneri Farms" farm and all of its dependants before rebuilding
 * cleanly through the real services. Guarded by ALLOW_DEMO_SEED=true and NODE_ENV !== 'production'.
 */
async function deleteExistingDemoFarm(): Promise<void> {
  const existingFarms = await Farm.find({
    $or: [{ slug: DEMO_SLUG }, { name: DEMO_FARM_NAME }]
  })
    .select('_id')
    .lean();

  if (existingFarms.length === 0) return;

  const farmIds = existingFarms.map((f) => f._id);
  const demoUsers = await User.find({ farm_id: { $in: farmIds } })
    .select('_id')
    .lean();
  const userIds = demoUsers.map((u) => u._id);

  await Promise.all([
    AuditLog.deleteMany({ farm_id: { $in: farmIds } }),
    Notification.deleteMany({ farm_id: { $in: farmIds } }),
    ChangeRequest.deleteMany({ farm_id: { $in: farmIds } }),
    PartnerLedger.deleteMany({ farm_id: { $in: farmIds } }),
    ExpenseAllocation.deleteMany({ farm_id: { $in: farmIds } }),
    Expense.deleteMany({ farm_id: { $in: farmIds } }),
    SprayLog.deleteMany({ farm_id: { $in: farmIds } }),
    Receipt.deleteMany({ farm_id: { $in: farmIds } }),
    Sale.deleteMany({ farm_id: { $in: farmIds } }),
    Attendance.deleteMany({ farm_id: { $in: farmIds } }),
    WorkerPayment.deleteMany({ farm_id: { $in: farmIds } }),
    SplitRule.deleteMany({ farm_id: { $in: farmIds } }),
    Partnership.deleteMany({ farm_id: { $in: farmIds } }),
    CropCycle.deleteMany({ farm_id: { $in: farmIds } }),
    Plot.deleteMany({ farm_id: { $in: farmIds } }),
    ExpenseCategory.deleteMany({ farm_id: { $in: farmIds } }),
    userIds.length > 0 ? UserPlace.deleteMany({ user_id: { $in: userIds } }) : Promise.resolve(),
    User.deleteMany({ farm_id: { $in: farmIds } }),
    Farm.deleteMany({ _id: { $in: farmIds } })
  ]);
}

async function seedDemo(): Promise<void> {
  if (env.NODE_ENV === 'production' || env.ALLOW_DEMO_SEED !== 'true') {
    console.error(
      'Refusing to run demo seed: requires ALLOW_DEMO_SEED=true and NODE_ENV !== "production".'
    );
    process.exit(1);
  }

  await mongoose.connect(env.MONGODB_URI);
  logger.info('Connected to MongoDB for demo seeding (Shivneri Farms)');

  for (const cat of GLOBAL_EXPENSE_CATEGORIES) {
    const { is_establishment, ...rest } = cat;
    await ExpenseCategory.updateOne(
      { farm_id: null, name: cat.name },
      {
        $set: { is_establishment: Boolean(is_establishment) },
        $setOnInsert: { farm_id: null, ...rest, is_active: true }
      },
      { upsert: true }
    );
  }
  for (const crop of CROP_MASTER) {
    await Crop.updateOne({ name: crop.name }, { $setOnInsert: crop }, { upsert: true });
  }

  const adminPhone = env.SEED_ADMIN_PHONE.trim() || '9999999999';
  const adminPin = env.SEED_ADMIN_PIN.trim() || '1234';
  const adminHash = await bcrypt.hash(adminPin, 10);
  await User.updateOne(
    { farm_id: null, phone: adminPhone },
    {
      $setOnInsert: {
        farm_id: null,
        name: 'Super Admin',
        phone: adminPhone,
        role: 'superadmin',
        pin_hash: adminHash,
        password_hash: adminHash,
        language: 'en',
        is_active: true
      }
    },
    { upsert: true }
  );

  // Scoped delete + clean rebuild of Shivneri Farms
  await deleteExistingDemoFarm();

  const farm = await Farm.create({
    name: DEMO_FARM_NAME,
    slug: DEMO_SLUG,
    village: 'Sawargaon Ghule',
    taluka: 'Sangamner',
    district: 'Ahilyanagar',
    state: 'Maharashtra',
    area_unit: 'acre',
    language: 'en',
    plan: 'pro',
    is_active: true,
    settings: {
      day_hours: 8,
      overtime_multiplier: 1.5,
      labour_advance_limit_paise: 500_000,
      worker_self_mark: true
    }
  });

  const defaultPinHash = await bcrypt.hash('1234', 10);

  const [owner, ramesh, worker1, worker2, worker3] = await Promise.all([
    User.create({
      farm_id: farm._id,
      name: 'Shivaji Patil',
      phone: '9800000001',
      role: 'owner',
      pin_hash: defaultPinHash,
      language: 'en',
      village: 'Sawargaon Ghule',
      is_active: true
    }),
    User.create({
      farm_id: farm._id,
      name: 'Ramesh',
      phone: '9800000002',
      role: 'partner',
      pin_hash: defaultPinHash,
      language: 'en',
      village: 'Varudi Pathar',
      is_active: true
    }),
    User.create({
      farm_id: farm._id,
      name: 'Ganesh Shinde',
      phone: '9800000011',
      role: 'worker',
      pin_hash: defaultPinHash,
      language: 'mr',
      village: 'Sawargaon Ghule',
      wage_type: 'daily',
      daily_rate_paise: 45_000,
      is_active: true
    }),
    User.create({
      farm_id: farm._id,
      name: 'Sunita Jadhav',
      phone: '9800000012',
      role: 'worker',
      pin_hash: defaultPinHash,
      language: 'mr',
      village: 'Varudi Pathar',
      wage_type: 'daily',
      daily_rate_paise: 40_000,
      is_active: true
    }),
    User.create({
      farm_id: farm._id,
      name: 'Vikas Pawar',
      phone: '9800000013',
      role: 'worker',
      pin_hash: defaultPinHash,
      language: 'mr',
      village: 'Sawargaon Ghule',
      wage_type: 'daily',
      daily_rate_paise: 50_000,
      is_active: true
    })
  ]);

  farm.set('owner_user_id', owner._id);
  await farm.save();

  const villageHits = await searchLocalVillages(farm.village, {
    districtHint: farm.district,
    limit: 1
  });
  const talukaFallback = resolveMaharashtraCoords(farm.taluka, farm.district);
  const defaultPlaceLabel = villageHits[0]?.name ?? `${farm.village} (approx, taluka centre)`;
  const defaultPlaceLat = villageHits[0]?.lat ?? talukaFallback.lat;
  const defaultPlaceLng = villageHits[0]?.lng ?? talukaFallback.lng;

  await UserPlace.create({
    user_id: owner._id,
    label: defaultPlaceLabel,
    lat: defaultPlaceLat,
    lng: defaultPlaceLng,
    source: villageHits[0]?.source ?? 'lgd_taluka_centre',
    is_default: true,
    sort_order: 0
  });

  const createdCats = await ExpenseCategory.insertMany(
    GLOBAL_EXPENSE_CATEGORIES.map((cat) => ({
      farm_id: farm._id,
      ...cat,
      is_active: true
    }))
  );
  const catIdByName = (pattern: RegExp): string => {
    const found = createdCats.find((c) => pattern.test(c.name)) ?? createdCats[0];
    if (!found?._id) {
      throw new Error(`Missing expense category matching ${pattern}`);
    }
    return found._id.toString();
  };

  const seedsCatId = catIdByName(/^Seeds/i);
  const fertCatId = catIdByName(/Fertilis/i);
  const pestCatId = catIdByName(/Pesticide/i);
  const dailyLabourCatId = catIdByName(/Daily Labour/i);
  const transportCatId = catIdByName(/Transport/i);
  const repairCatId = catIdByName(/Repairs|Machinery/i);

  const [tomatoCrop, mangoCrop] = await Promise.all([
    Crop.findOne({ name: 'Tomato' }).lean(),
    Crop.findOne({ name: 'Mango' }).lean()
  ]);

  // Plot 1 & Tomato cycle (1 acre, partnership with Ramesh -> Rs 70,500 closing)
  const plot1 = await Plot.create({
    farm_id: farm._id,
    client_uuid: `${DEMO_SLUG}-plot-1`,
    name: 'Plot 1 — Riverbank',
    survey_no: '104/2',
    area: 1,
    area_unit: 'acre',
    village: 'Pimpalgaon Baswant',
    ownership: 'owned',
    lat: 20.167,
    lng: 73.983
  });

  const tomatoPlanting = new Date('2026-06-01T00:00:00.000Z');
  const tomatoCycle = await CropCycle.create({
    farm_id: farm._id,
    client_uuid: `${DEMO_SLUG}-cycle-tomato`,
    plot_id: plot1._id,
    crop_id: tomatoCrop?._id ?? null,
    crop_name: 'Tomato',
    variety: 'Abhinav',
    mode: 'batch',
    season_label: 'kharif2026',
    planting_date: tomatoPlanting,
    expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
    area: 1,
    status: 'active',
    has_partnership: true,
    notes: 'Worked example tomato batch with partner Ramesh (50% revenue, 50/50 inputs, 100% labour to partner).'
  });

  const partnership = await Partnership.create({
    farm_id: farm._id,
    cycle_id: tomatoCycle._id,
    partner_user_id: ramesh._id,
    partner_name: 'Ramesh',
    revenue_share_pct: 50,
    start_date: tomatoPlanting,
    status: 'active',
    approval_required: true
  });

  await SplitRule.create(
    createdCats.map((cat) =>
      cat.is_labour
        ? {
            farm_id: farm._id,
            partnership_id: partnership._id,
            category_id: cat._id,
            bearer: 'partner' as const,
            farmer_pct: 0,
            partner_pct: 100,
            effective_from: tomatoPlanting
          }
        : {
            farm_id: farm._id,
            partnership_id: partnership._id,
            category_id: cat._id,
            bearer: 'both' as const,
            farmer_pct: 50,
            partner_pct: 50,
            effective_from: tomatoPlanting
          }
    )
  );

  const actor = { farmId: farm._id.toString(), userId: owner._id.toString(), role: 'owner' as const };
  const pid = partnership._id.toString();

  await createExpense(
    {
      client_uuid: `${DEMO_SLUG}-tomato-e1`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      category_id: seedsCatId,
      amount_paise: 800_000,
      paid_by_user_id: owner._id.toString(),
      expense_date: '2026-06-01',
      description: 'Tomato hybrid seeds'
    },
    actor
  );
  await createExpense(
    {
      client_uuid: `${DEMO_SLUG}-tomato-e2`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      category_id: fertCatId,
      amount_paise: 1_200_000,
      paid_by_user_id: ramesh._id.toString(),
      expense_date: '2026-06-05',
      description: 'DAP & Urea basal dose'
    },
    actor
  );
  await createExpense(
    {
      client_uuid: `${DEMO_SLUG}-tomato-e3`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      category_id: pestCatId,
      amount_paise: 400_000,
      paid_by_user_id: owner._id.toString(),
      expense_date: '2026-06-10',
      description: 'Fungal spray protection'
    },
    actor
  );
  await createExpense(
    {
      client_uuid: `${DEMO_SLUG}-tomato-e4`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      category_id: dailyLabourCatId,
      amount_paise: 800_000,
      paid_by_user_id: owner._id.toString(),
      expense_date: '2026-06-30',
      description: 'Bamboo staking labour'
    },
    actor
  );
  await createExpense(
    {
      client_uuid: `${DEMO_SLUG}-tomato-e5`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      category_id: dailyLabourCatId,
      amount_paise: 600_000,
      paid_by_user_id: ramesh._id.toString(),
      expense_date: '2026-07-15',
      description: 'Weeding & pruning labour'
    },
    actor
  );
  await recordManualLedgerTransaction(
    pid,
    {
      type: 'cash_advance',
      amount_paise: 2_000_000,
      entry_date: '2026-07-20',
      narration: 'Cash advance paid to Ramesh'
    },
    actor
  );
  await createExpense(
    {
      client_uuid: `${DEMO_SLUG}-tomato-e6`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      category_id: transportCatId,
      amount_paise: 300_000,
      paid_by_user_id: owner._id.toString(),
      expense_date: '2026-08-12',
      description: 'Crate transport to Nashik mandi'
    },
    actor
  );
  await createSaleWithLedger(
    {
      client_uuid: `${DEMO_SLUG}-tomato-s1`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      sale_date: '2026-08-18',
      buyer_name: 'Sahyadri Vegetable Traders',
      buyer_type: 'trader',
      lot_no: 'LOT-01',
      grade: 'A',
      quantity: 8000,
      unit: 'kg',
      rate_paise: 2_500,
      deductions: [],
      received_by_user_id: owner._id.toString(),
      payment_status: 'paid'
    },
    actor
  );

  // Plot 2 & Mango cycle (2 acres, no partnership, 3 years orchard expenses + 1 harvest)
  const plot2 = await Plot.create({
    farm_id: farm._id,
    client_uuid: `${DEMO_SLUG}-plot-2`,
    name: 'Plot 2 — Hill Orchard',
    survey_no: '218/1',
    area: 2,
    area_unit: 'acre',
    village: 'Pimpalgaon Baswant',
    ownership: 'owned',
    lat: 20.171,
    lng: 73.991
  });

  const mangoCycle = await CropCycle.create({
    farm_id: farm._id,
    client_uuid: `${DEMO_SLUG}-cycle-mango`,
    plot_id: plot2._id,
    crop_id: mangoCrop?._id ?? null,
    crop_name: 'Mango',
    variety: 'Kesar',
    mode: 'orchard',
    season_label: 'annual',
    planting_date: new Date('2024-06-01T00:00:00.000Z'),
    expected_harvest_date: null,
    area: 2,
    status: 'active',
    has_partnership: false,
    notes: 'Solo 2-acre Kesar orchard with multi-year expenses.'
  });

  const orchardExpenses = [
    { uuid: `${DEMO_SLUG}-mango-e1`, date: '2024-07-10', cat: fertCatId, amount: 1_800_000, desc: 'Year 1 FYM & neem cake manure' },
    { uuid: `${DEMO_SLUG}-mango-e2`, date: '2024-11-15', cat: repairCatId, amount: 1_400_000, desc: 'Year 1 drip lateral installation & repair' },
    { uuid: `${DEMO_SLUG}-mango-e3`, date: '2025-07-05', cat: dailyLabourCatId, amount: 1_100_000, desc: 'Year 2 canopy pruning labour' },
    { uuid: `${DEMO_SLUG}-mango-e4`, date: '2025-12-20', cat: pestCatId, amount: 950_000, desc: 'Year 2 flowering hopper & mildew spray' },
    { uuid: `${DEMO_SLUG}-mango-e5`, date: '2026-04-22', cat: dailyLabourCatId, amount: 1_250_000, desc: 'Year 3 mango picking & grading labour' },
    { uuid: `${DEMO_SLUG}-mango-e6`, date: '2026-04-25', cat: transportCatId, amount: 650_000, desc: 'Year 3 orchard dispatch transport' }
  ];

  for (const item of orchardExpenses) {
    await createExpense(
      {
        client_uuid: item.uuid,
        cycle_id: mangoCycle._id.toString(),
        plot_id: plot2._id.toString(),
        category_id: item.cat,
        amount_paise: item.amount,
        paid_by_user_id: owner._id.toString(),
        expense_date: item.date,
        description: item.desc
      },
      actor
    );
  }

  await createSaleWithLedger(
    {
      client_uuid: `${DEMO_SLUG}-mango-s1`,
      cycle_id: mangoCycle._id.toString(),
      plot_id: plot2._id.toString(),
      sale_date: '2026-04-28',
      buyer_name: 'Mumbai APMC Mango Export',
      buyer_type: 'export',
      lot_no: 'KESAR-01',
      grade: 'A',
      quantity: 4500,
      unit: 'kg',
      rate_paise: 6_500,
      deductions: [{ type: 'commission', amount_paise: 500_000, note: 'APMC commission' }],
      received_by_user_id: owner._id.toString(),
      payment_status: 'partial'
    },
    actor
  );

  // Worker attendance dated relative to today inside the current IST month
  // so WorkerHome & WorkerDays immediately reflect current wages & balance.
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const curYear = istNow.getUTCFullYear();
  const curMonth = istNow.getUTCMonth();
  const curDay = istNow.getUTCDate();
  const attDay1 = curDay >= 3 ? curDay - 2 : 1;
  const attDay2 = curDay >= 3 ? curDay - 1 : 2;
  const attOtherDay = curDay >= 3 ? curDay - 1 : 1;

  await Attendance.insertMany([
    {
      farm_id: farm._id,
      client_uuid: `${DEMO_SLUG}-att-1`,
      worker_id: worker1._id,
      cycle_id: tomatoCycle._id,
      plot_id: plot1._id,
      work_date: new Date(Date.UTC(curYear, curMonth, attDay1)),
      work_type: 'Staking',
      employer_type: 'partner',
      employer_user_id: ramesh._id,
      day_fraction: 1,
      wage_type: 'daily',
      rate_paise: 45_000,
      wage_paise: 45_000,
      overtime_paise: 0,
      status: 'approved',
      created_by: owner._id
    },
    {
      farm_id: farm._id,
      client_uuid: `${DEMO_SLUG}-att-2`,
      worker_id: worker1._id,
      cycle_id: tomatoCycle._id,
      plot_id: plot1._id,
      work_date: new Date(Date.UTC(curYear, curMonth, attDay2)),
      work_type: 'Weeding',
      employer_type: 'partner',
      employer_user_id: ramesh._id,
      day_fraction: 1,
      wage_type: 'daily',
      rate_paise: 45_000,
      wage_paise: 45_000,
      overtime_paise: 0,
      status: 'approved',
      created_by: owner._id
    },
    {
      farm_id: farm._id,
      client_uuid: `${DEMO_SLUG}-att-3`,
      worker_id: worker2._id,
      cycle_id: mangoCycle._id,
      plot_id: plot2._id,
      work_date: new Date(Date.UTC(curYear, curMonth, attOtherDay)),
      work_type: 'Mango picking',
      employer_type: 'farmer',
      employer_user_id: owner._id,
      day_fraction: 1,
      wage_type: 'daily',
      rate_paise: 40_000,
      wage_paise: 40_000,
      overtime_paise: 0,
      status: 'approved',
      created_by: owner._id
    },
    {
      farm_id: farm._id,
      client_uuid: `${DEMO_SLUG}-att-4`,
      worker_id: worker3._id,
      cycle_id: mangoCycle._id,
      plot_id: plot2._id,
      work_date: new Date(Date.UTC(curYear, curMonth, attOtherDay)),
      work_type: 'Sorting',
      employer_type: 'farmer',
      employer_user_id: owner._id,
      day_fraction: 1,
      wage_type: 'daily',
      rate_paise: 50_000,
      wage_paise: 50_000,
      overtime_paise: 0,
      status: 'approved',
      created_by: owner._id
    }
  ]);

  await WorkerPayment.create({
    farm_id: farm._id,
    client_uuid: `${DEMO_SLUG}-wpay-1`,
    worker_id: worker1._id,
    type: 'advance',
    amount_paise: 30_000,
    mode: 'cash',
    payment_date: new Date(Date.UTC(curYear, curMonth, attDay2)),
    paid_by_user_id: owner._id,
    notes: 'Demo advance',
    status: 'posted'
  });

  // Two spray logs on Tomato cycle: one historical outside PHI, one inside active PHI window
  const pastSprayYmd = toIstCalendarYmd(new Date(Date.now() - 25 * 86_400_000));
  const recentSprayYmd = toIstCalendarYmd(new Date());
  await createSprayLog(
    {
      client_uuid: `${DEMO_SLUG}-spray-1`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      applied_on: pastSprayYmd,
      chemical_name: 'Mancozeb 75WP',
      dose: 2.5,
      dose_unit: 'g/L',
      water_litres: 200,
      phi_days: 7,
      applied_by: 'Ramesh',
      notes: 'Early blight preventive spray (PHI completed)'
    },
    actor
  );
  await createSprayLog(
    {
      client_uuid: `${DEMO_SLUG}-spray-2`,
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      applied_on: recentSprayYmd,
      chemical_name: 'Imidacloprid 17.8SL',
      dose: 0.5,
      dose_unit: 'ml/L',
      water_litres: 200,
      phi_days: 7,
      applied_by: 'Ganesh Shinde',
      notes: 'Whitefly spray — active PHI window'
    },
    actor
  );

  const ledgerCheck = await getLedger(pid, { farmId: farm._id.toString() });
  logger.info(
    {
      farm_id: farm._id.toString(),
      user_id: actor.userId,
      partnership_id: pid,
      farmName: farm.name,
      tomatoPartnerBalancePaise: ledgerCheck.balance_paise,
      ledgerEntriesCount: ledgerCheck.lines.length,
      closingSentence: ledgerCheck.summary_sentence
    },
    'Demo seed complete'
  );

  await mongoose.disconnect();
  process.exit(0);
}

seedDemo().catch((err) => {
  console.error('Demo seed failed:', err);
  process.exit(1);
});

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from '../../server/node_modules/bcryptjs/index.js';
import express from '../../server/node_modules/express/index.js';
import mongoose from '../../server/node_modules/mongoose/index.js';
import { MongoMemoryReplSet } from '../../server/node_modules/mongodb-memory-server/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const clientDist = path.join(repoRoot, 'client', 'dist');
const port = Number(process.env.E2E_PORT || 4179);

async function main() {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, name: 'rs-e2e' }
  });
  const mongoUri = replSet.getUri();

  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = mongoUri;
  process.env.ALLOW_DEMO_SEED = 'false';
  process.env.CLIENT_ORIGIN = `http://localhost:${port}`;
  process.env.WEBAUTHN_RP_ID = 'localhost';
  process.env.RATE_LIMIT_LOGIN = '5000';
  process.env.RATE_LIMIT_GLOBAL = '50000';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e_test_jwt_secret_key_0123456789abcdef';
  process.env.JWT_REFRESH_SECRET =
    process.env.JWT_REFRESH_SECRET || 'e2e_test_refresh_secret_key_0123456789abcdef';

  await mongoose.connect(mongoUri, { autoIndex: false });

  const [
    { default: Crop },
    { default: CropCycle },
    { default: ExpenseCategory },
    { default: Farm },
    { default: MandiPrice },
    { default: MarketSyncRun },
    { default: Partnership },
    { default: Plot },
    { default: SplitRule },
    { default: User },
    { default: UserPlace },
    { createExpense },
    { createSaleWithLedger },
    { createSprayLog, toIstCalendarYmd },
    { createApp }
  ] = await Promise.all([
    import('../../server/src/db/models/Crop.js'),
    import('../../server/src/db/models/CropCycle.js'),
    import('../../server/src/db/models/ExpenseCategory.js'),
    import('../../server/src/db/models/Farm.js'),
    import('../../server/src/db/models/MandiPrice.js'),
    import('../../server/src/db/models/MarketSyncRun.js'),
    import('../../server/src/db/models/Partnership.js'),
    import('../../server/src/db/models/Plot.js'),
    import('../../server/src/db/models/SplitRule.js'),
    import('../../server/src/db/models/User.js'),
    import('../../server/src/db/models/UserPlace.js'),
    import('../../server/src/services/expense.service.js'),
    import('../../server/src/services/sale.service.js'),
    import('../../server/src/services/spray.service.js'),
    import('../../server/src/index.js')
  ]);

  // Ensure every collection and index exists before running transactions
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));

  const pinHash = await bcrypt.hash('1234', 10);
  const farm = await Farm.create({
    name: 'Shivneri Farms',
    slug: 'shivneri-farms',
    village: 'Manchar',
    taluka: 'Ambegaon',
    district: 'Pune',
    state: 'Maharashtra',
    area_unit: 'guntha',
    language: 'en'
  });

  const owner = await User.create({
    farm_id: farm._id,
    name: 'Shivaji Patil',
    phone: '9800000001',
    role: 'owner',
    pin_hash: pinHash,
    language: 'en',
    is_active: true
  });
  farm.owner_user_id = owner._id;
  await farm.save();

  const partner = await User.create({
    farm_id: farm._id,
    name: 'Ramesh',
    phone: '9800000002',
    role: 'partner',
    pin_hash: pinHash,
    language: 'en',
    is_active: true
  });

  await User.create({
    farm_id: farm._id,
    name: 'Ganesh Shinde',
    phone: '9800000011',
    role: 'worker',
    pin_hash: pinHash,
    daily_rate_paise: 40000,
    wage_type: 'daily',
    language: 'mr',
    is_active: true
  });

  const [seedsCat, labourCat] = await Promise.all([
    ExpenseCategory.create({
      farm_id: farm._id,
      name: 'Seeds',
      names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
      group: 'seeds',
      default_bearer: 'both',
      default_farmer_pct: 50,
      default_partner_pct: 50,
      is_labour: false,
      is_active: true
    }),
    ExpenseCategory.create({
      farm_id: farm._id,
      name: 'Labour',
      names: { en: 'Labour', mr: 'मजुरी', hi: 'मज़दूरी' },
      group: 'labour',
      default_bearer: 'partner',
      default_farmer_pct: 0,
      default_partner_pct: 100,
      is_labour: true,
      is_active: true
    })
  ]);

  const tomatoCrop = await Crop.create({
    name: 'Tomato',
    names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
    mode: 'batch',
    category: 'vegetable',
    typical_duration_days: 90
  });

  const plot1 = await Plot.create({
    farm_id: farm._id,
    name: 'Plot 1 — Canal Side',
    area: 40,
    area_unit: 'guntha',
    village: 'Manchar',
    crop_history: []
  });

  const plantingDate = new Date('2026-06-01T00:00:00Z');
  const tomatoCycle = await CropCycle.create({
    farm_id: farm._id,
    plot_id: plot1._id,
    crop_id: tomatoCrop._id,
    crop_name: 'Tomato',
    season_label: 'Kharif 2026',
    mode: 'batch',
    status: 'active',
    planting_date: plantingDate,
    area: 40,
    has_partnership: true
  });

  const partnership = await Partnership.create({
    farm_id: farm._id,
    cycle_id: tomatoCycle._id,
    partner_user_id: partner._id,
    partner_name: 'Ramesh',
    revenue_share_pct: 50,
    start_date: plantingDate,
    status: 'active'
  });

  await SplitRule.create([
    {
      farm_id: farm._id,
      partnership_id: partnership._id,
      category_id: seedsCat._id,
      bearer: 'both',
      farmer_pct: 50,
      partner_pct: 50,
      effective_from: plantingDate
    },
    {
      farm_id: farm._id,
      partnership_id: partnership._id,
      category_id: labourCat._id,
      bearer: 'partner',
      farmer_pct: 0,
      partner_pct: 100,
      effective_from: plantingDate
    }
  ]);

  const actor = { farmId: farm._id.toString(), userId: owner._id.toString(), role: 'owner' };
  await createExpense(
    {
      client_uuid: 'e2e-seed-exp-1',
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      category_id: seedsCat._id.toString(),
      amount_paise: 800000,
      paid_by_user_id: owner._id.toString(),
      expense_date: '2026-06-02',
      description: 'Tomato seedlings'
    },
    actor
  );

  await createSaleWithLedger(
    {
      client_uuid: 'e2e-seed-sale-1',
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      sale_date: '2026-08-18',
      buyer_name: 'Nashik Buyer',
      buyer_type: 'mandi',
      quantity: 8000,
      rate_paise: 2500,
      received_by_user_id: owner._id.toString(),
      payment_status: 'paid'
    },
    actor
  );

  await createSprayLog(
    {
      client_uuid: 'e2e-seed-spray-1',
      cycle_id: tomatoCycle._id.toString(),
      plot_id: plot1._id.toString(),
      applied_on: toIstCalendarYmd(new Date(Date.now() - 2 * 86_400_000)),
      chemical_name: 'Imidacloprid 17.8SL',
      dose: 0.5,
      dose_unit: 'ml/L',
      water_litres: 200,
      phi_days: 7,
      applied_by: 'Ganesh Shinde',
      notes: 'Active PHI spray window'
    },
    actor
  );

  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);
  await Promise.all([
    MandiPrice.create({
      commodity: 'Tomato',
      commodity_key: 'tomato',
      state: 'Maharashtra',
      district: 'Pune',
      market: 'Pune APMC',
      variety: 'Local',
      arrival_date: todayUtc,
      min_paise: 180000,
      max_paise: 260000,
      modal_paise: 230000
    }),
    MarketSyncRun.create({
      status: 'succeeded',
      trigger: 'manual',
      started_at: new Date(),
      finished_at: new Date(),
      rows_upserted: 1,
      pages_fetched: 1,
      distinct_commodities: 1,
      distinct_markets: 1
    }),
    UserPlace.create({
      user_id: owner._id,
      label: 'Manchar, Pune',
      lat: 19.005,
      lng: 73.943,
      is_default: true
    })
  ]);

  const apiApp = createApp();
  const staticApp = express();
  staticApp.use(express.static(clientDist));
  staticApp.get('*', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });

  const server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (url.startsWith('/api/') || url.startsWith('/health') || url.startsWith('/uploads')) {
      apiApp(req, res);
      return;
    }
    staticApp(req, res);
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`E2E_HARNESS_READY http://localhost:${port}`);
  });

  const cleanup = async () => {
    server.close();
    await mongoose.disconnect().catch(() => undefined);
    await replSet.stop().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGINT', () => void cleanup());
  process.on('SIGTERM', () => void cleanup());
}

main().catch((err) => {
  console.error('E2E harness error:', err);
  process.exit(1);
});

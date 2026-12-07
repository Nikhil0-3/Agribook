import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ensureCommoditiesSeeded } from './commoditiesCatalog.js';
import Crop from './models/Crop.js';
import ExpenseCategory from './models/ExpenseCategory.js';
import User from './models/User.js';
import { CROP_MASTER, GLOBAL_EXPENSE_CATEGORIES } from './templates.js';

async function seed(): Promise<void> {
  const seedPhone = env.SEED_ADMIN_PHONE.trim();
  const seedPin = env.SEED_ADMIN_PIN.trim();

  if (!seedPhone || !seedPin) {
    console.error('Missing required env for seed: SEED_ADMIN_PHONE and SEED_ADMIN_PIN');
    process.exit(1);
  }

  await mongoose.connect(env.MONGODB_URI);
  logger.info('Connected to MongoDB for seeding');

  const legacyEmptyPhoneUsers = await User.find({ phone: '' }).select('_id').lean();
  for (const legacyUser of legacyEmptyPhoneUsers) {
    await User.updateOne(
      { _id: legacyUser._id },
      { $set: { phone: `legacy-${legacyUser._id.toString()}` } }
    );
  }
  await User.syncIndexes();

  let categoriesCreated = 0;
  for (const cat of GLOBAL_EXPENSE_CATEGORIES) {
    const { is_establishment, ...rest } = cat;
    const res = await ExpenseCategory.updateOne(
      { farm_id: null, name: cat.name },
      {
        $set: { is_establishment: Boolean(is_establishment) },
        $setOnInsert: {
          farm_id: null,
          ...rest,
          is_active: true
        }
      },
      { upsert: true }
    );
    if (res.upsertedCount > 0) categoriesCreated++;
  }

  let cropsCreated = 0;
  for (const crop of CROP_MASTER) {
    const res = await Crop.updateOne(
      { name: crop.name },
      { $setOnInsert: crop },
      { upsert: true }
    );
    if (res.upsertedCount > 0) cropsCreated++;
  }

  const commoditiesRes = await ensureCommoditiesSeeded();

  const pinHash = await bcrypt.hash(seedPin, 10);
  const adminRes = await User.updateOne(
    { farm_id: null, phone: seedPhone },
    {
      $setOnInsert: {
        farm_id: null,
        name: 'Super Admin',
        phone: seedPhone,
        role: 'superadmin',
        pin_hash: pinHash,
        password_hash: pinHash,
        language: 'en',
        is_active: true
      }
    },
    { upsert: true }
  );

  logger.info(
    {
      categoriesCreated,
      categoriesTotal: GLOBAL_EXPENSE_CATEGORIES.length,
      cropsCreated,
      cropsTotal: CROP_MASTER.length,
      commoditiesInserted: commoditiesRes.inserted,
      commoditiesTotal: commoditiesRes.total,
      superadminCreated: adminRes.upsertedCount > 0
    },
    'Seed complete'
  );

  await mongoose.disconnect();
  process.exit(0);
}

seed().catch((err) => {
  logger.error({ err }, 'Seed failed');
  process.exit(1);
});

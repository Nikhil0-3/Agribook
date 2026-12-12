import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { COMMODITY_CATALOG } from './commoditiesCatalog.js';
import { CROP_MASTER, GLOBAL_EXPENSE_CATEGORIES } from './templates.js';

export interface MultilingualMigrationSummary {
  crops_updated: number;
  expense_categories_updated: number;
  commodities_updated: number;
  villages_updated: number;
}

export async function migrateMultilingualNames(): Promise<MultilingualMigrationSummary> {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB connection is not initialized');
  }

  const cropHiMap = new Map(CROP_MASTER.map((c) => [c.name.toLowerCase(), c.names.hi]));
  const catHiMap = new Map(GLOBAL_EXPENSE_CATEGORIES.map((c) => [c.name.toLowerCase(), c.names.hi]));
  const commodityHiMap = new Map(
    COMMODITY_CATALOG.map((c) => [c.canonical_key.toLowerCase(), c.names.hi])
  );

  let cropsUpdated = 0;
  const cropRows = await db.collection('crops').find({}).toArray();
  for (const row of cropRows) {
    const existingNames = (row.names ?? {}) as { en?: string; mr?: string; hi?: string };
    const en = (existingNames.en ?? String(row.name ?? '')).trim();
    const mr = (existingNames.mr ?? String(row.local_name ?? '')).trim();
    const hi = (existingNames.hi ?? cropHiMap.get(en.toLowerCase()) ?? '').trim();
    await db.collection('crops').updateOne(
      { _id: row._id },
      {
        $set: { names: { en, mr, hi } },
        $unset: { local_name: '' }
      }
    );
    cropsUpdated += 1;
  }

  let catsUpdated = 0;
  const catRows = await db.collection('expense_categories').find({}).toArray();
  for (const row of catRows) {
    const existingNames = (row.names ?? {}) as { en?: string; mr?: string; hi?: string };
    const en = (existingNames.en ?? String(row.name ?? '')).trim();
    const mr = (existingNames.mr ?? String(row.local_name ?? '')).trim();
    const hi = (existingNames.hi ?? catHiMap.get(en.toLowerCase()) ?? '').trim();
    await db.collection('expense_categories').updateOne(
      { _id: row._id },
      {
        $set: { names: { en, mr, hi } },
        $unset: { local_name: '' }
      }
    );
    catsUpdated += 1;
  }

  let commoditiesUpdated = 0;
  const commRows = await db.collection('commodities').find({}).toArray();
  for (const row of commRows) {
    const existingNames = (row.names ?? {}) as { en?: string; mr?: string; hi?: string };
    const en = (existingNames.en ?? String(row.canonical_name ?? '')).trim();
    const mr = (existingNames.mr ?? String(row.local_name ?? '')).trim();
    const key = String(row.canonical_key ?? '').toLowerCase();
    const hi = (existingNames.hi ?? commodityHiMap.get(key) ?? '').trim();
    await db.collection('commodities').updateOne(
      { _id: row._id },
      {
        $set: { names: { en, mr, hi } },
        $unset: { local_name: '' }
      }
    );
    commoditiesUpdated += 1;
  }

  let villagesUpdated = 0;
  const villageCursor = db.collection('villages').find(
    { $or: [{ names: { $exists: false } }, { name_local: { $exists: true } }] },
    { projection: { _id: 1, name: 1, name_local: 1, names: 1 } }
  );

  const ops: Array<Parameters<ReturnType<typeof db.collection>['bulkWrite']>[0][number]> = [];

  for await (const row of villageCursor) {
    const existingNames = (row.names ?? {}) as { en?: string; mr?: string; hi?: string };
    const en = (existingNames.en ?? String(row.name ?? '')).trim();
    const mr = (existingNames.mr ?? String(row.name_local ?? '')).trim();
    const hi = (existingNames.hi ?? '').trim();
    ops.push({
      updateOne: {
        filter: { _id: row._id },
        update: {
          $set: { names: { en, mr, hi } },
          $unset: { name_local: '' }
        }
      }
    });
    if (ops.length >= 1000) {
      await db.collection('villages').bulkWrite(ops, { ordered: false });
      villagesUpdated += ops.length;
      ops.length = 0;
    }
  }
  if (ops.length > 0) {
    await db.collection('villages').bulkWrite(ops, { ordered: false });
    villagesUpdated += ops.length;
  }

  return {
    crops_updated: cropsUpdated,
    expense_categories_updated: catsUpdated,
    commodities_updated: commoditiesUpdated,
    villages_updated: villagesUpdated
  };
}

async function runCli(): Promise<void> {
  await mongoose.connect(env.MONGODB_URI);
  logger.info('Running migrate-multilingual-names');
  const summary = await migrateMultilingualNames();
  logger.info({ summary }, 'Multilingual master names migration complete');
  await mongoose.disconnect();
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]!).href;

if (isEntrypoint) {
  runCli().catch((err) => {
    logger.error({ err }, 'migrate-multilingual-names failed');
    process.exit(1);
  });
}


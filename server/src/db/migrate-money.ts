import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

interface FieldRenameRule {
  collection: string;
  fields: Array<{ oldField: string; newField: string }>;
  isFinancial: boolean;
}

const RULES: FieldRenameRule[] = [
  {
    collection: 'expenses',
    fields: [
      { oldField: 'amount', newField: 'amount_paise' },
      { oldField: 'rate', newField: 'rate_paise' }
    ],
    isFinancial: true
  },
  {
    collection: 'worker_payments',
    fields: [{ oldField: 'amount', newField: 'amount_paise' }],
    isFinancial: true
  },
  {
    collection: 'sales',
    fields: [
      { oldField: 'rate', newField: 'rate_paise' },
      { oldField: 'gross', newField: 'gross_paise' },
      { oldField: 'net', newField: 'net_paise' }
    ],
    isFinancial: true
  },
  {
    collection: 'attendance',
    fields: [
      { oldField: 'wage_amount', newField: 'wage_paise' },
      { oldField: 'rate', newField: 'rate_paise' }
    ],
    isFinancial: true
  },
  {
    collection: 'mandi_prices',
    fields: [
      { oldField: 'modal_price', newField: 'modal_paise' },
      { oldField: 'min_price', newField: 'min_paise' },
      { oldField: 'max_price', newField: 'max_paise' }
    ],
    isFinancial: false
  }
];

async function migrate(): Promise<void> {
  await mongoose.connect(env.MONGODB_URI);
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database handle unavailable after connection');
  }

  for (const rule of RULES) {
    const col = db.collection(rule.collection);
    const docs = await col.find({}).toArray();
    let updated = 0;

    for (const doc of docs) {
      const setPayload: Record<string, unknown> = {};
      const unsetPayload: Record<string, ''> = {};

      for (const { oldField, newField } of rule.fields) {
        if (doc[oldField] !== undefined && doc[oldField] !== null) {
          const numericVal = Number(doc[oldField]);
          if (Number.isFinite(numericVal)) {
            setPayload[newField] = Math.round(numericVal * 100);
          }
          unsetPayload[oldField] = '';
        }
      }

      if (!doc.farm_id && doc.admin_id) {
        setPayload.farm_id = doc.admin_id;
      }

      if (rule.isFinancial && !doc.status) {
        setPayload.status = 'posted';
      }

      if (Object.keys(setPayload).length > 0 || Object.keys(unsetPayload).length > 0) {
        await col.updateOne(
          { _id: doc._id },
          {
            ...(Object.keys(setPayload).length > 0 ? { $set: setPayload } : {}),
            ...(Object.keys(unsetPayload).length > 0 ? { $unset: unsetPayload } : {})
          }
        );
        updated++;
      }
    }

    logger.info({ collection: rule.collection, scanned: docs.length, updated }, 'Migrated collection');
  }

  await mongoose.disconnect();
  logger.info('Money and tenant migration complete.');
}

migrate().catch((err) => {
  logger.error({ err }, 'Migration failed');
  process.exit(1);
});

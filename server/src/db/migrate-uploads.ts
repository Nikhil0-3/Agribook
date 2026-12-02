import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import ChangeRequest from './models/ChangeRequest.js';
import Expense from './models/Expense.js';
import Sale from './models/Sale.js';
import {
  isDataImageUrl,
  isLocalUploadPath,
  normalizeStoredPhotoUrl,
  uploadPhotoBuffer
} from '../services/storage.service.js';

export interface UploadPathAuditReport {
  expenses_with_photo: number;
  expenses_local_paths: number;
  expenses_data_urls: number;
  sales_with_photo: number;
  sales_local_paths: number;
  sales_data_urls: number;
  change_requests_local_paths: number;
  total_local_path_docs: number;
  migrated_count: number;
  sample_ids: Array<{ collection: string; id: string; field: string; value: string }>;
}

export async function inspectAndMigrateUploadPaths(options: {
  apply?: boolean;
  publicBaseUrl?: string;
} = {}): Promise<UploadPathAuditReport> {
  const apply = Boolean(options.apply);
  const requestOrigin = options.publicBaseUrl?.trim() || env.UPLOAD_PUBLIC_BASE_URL || undefined;

  const [expenses, sales, requests] = await Promise.all([
    Expense.find({ bill_photo_url: { $nin: ['', null] } })
      .select('_id farm_id bill_photo_url')
      .lean(),
    Sale.find({ receipt_photo_url: { $nin: ['', null] } })
      .select('_id farm_id receipt_photo_url')
      .lean(),
    ChangeRequest.find({
      $or: [
        { 'payload.bill_photo_url': { $exists: true, $ne: '' } },
        { 'payload.receipt_photo_url': { $exists: true, $ne: '' } }
      ]
    })
      .select('_id farm_id payload')
      .lean()
  ]);

  let expensesLocal = 0;
  let expensesData = 0;
  let salesLocal = 0;
  let salesData = 0;
  let changeRequestsLocal = 0;
  let migratedCount = 0;
  const sampleIds: UploadPathAuditReport['sample_ids'] = [];

  const maybeMigrateLocalValue = async (
    val: string,
    kind: 'bill' | 'receipt',
    farmId: string
  ): Promise<string | null> => {
    if (isDataImageUrl(val)) {
      return normalizeStoredPhotoUrl(val, { kind, farmId, requestOrigin });
    }
    if (isLocalUploadPath(val)) {
      const cleaned = val.trim().replace(/^\/?uploads[\\/]/i, '').replace(/^[\\/]+/, '');
      const localCandidate = path.resolve(env.UPLOAD_DIR, cleaned);
      if (fs.existsSync(localCandidate) && fs.statSync(localCandidate).isFile()) {
        const buffer = await fs.promises.readFile(localCandidate);
        const uploaded = await uploadPhotoBuffer({
          buffer,
          originalName: path.basename(localCandidate),
          mimeType: 'image/jpeg',
          kind,
          farmId,
          requestOrigin
        });
        return uploaded.url;
      }
    }
    return null;
  };

  for (const exp of expenses) {
    const val = String(exp.bill_photo_url ?? '').trim();
    if (isLocalUploadPath(val)) {
      expensesLocal += 1;
      if (sampleIds.length < 20) {
        sampleIds.push({
          collection: 'expenses',
          id: exp._id.toString(),
          field: 'bill_photo_url',
          value: val.slice(0, 80)
        });
      }
      if (apply) {
        const nextUrl = await maybeMigrateLocalValue(val, 'bill', exp.farm_id.toString());
        if (nextUrl) {
          await Expense.updateOne({ _id: exp._id }, { $set: { bill_photo_url: nextUrl } });
          migratedCount += 1;
        }
      }
    } else if (isDataImageUrl(val)) {
      expensesData += 1;
      if (apply) {
        const nextUrl = await maybeMigrateLocalValue(val, 'bill', exp.farm_id.toString());
        if (nextUrl) {
          await Expense.updateOne({ _id: exp._id }, { $set: { bill_photo_url: nextUrl } });
          migratedCount += 1;
        }
      }
    }
  }

  for (const sale of sales) {
    const val = String(sale.receipt_photo_url ?? '').trim();
    if (isLocalUploadPath(val)) {
      salesLocal += 1;
      if (sampleIds.length < 20) {
        sampleIds.push({
          collection: 'sales',
          id: sale._id.toString(),
          field: 'receipt_photo_url',
          value: val.slice(0, 80)
        });
      }
      if (apply) {
        const nextUrl = await maybeMigrateLocalValue(val, 'receipt', sale.farm_id.toString());
        if (nextUrl) {
          await Sale.updateOne({ _id: sale._id }, { $set: { receipt_photo_url: nextUrl } });
          migratedCount += 1;
        }
      }
    } else if (isDataImageUrl(val)) {
      salesData += 1;
      if (apply) {
        const nextUrl = await maybeMigrateLocalValue(val, 'receipt', sale.farm_id.toString());
        if (nextUrl) {
          await Sale.updateOne({ _id: sale._id }, { $set: { receipt_photo_url: nextUrl } });
          migratedCount += 1;
        }
      }
    }
  }

  for (const reqRow of requests) {
    const payload = (reqRow.payload ?? {}) as Record<string, unknown>;
    const billVal = typeof payload.bill_photo_url === 'string' ? payload.bill_photo_url.trim() : '';
    const receiptVal =
      typeof payload.receipt_photo_url === 'string' ? payload.receipt_photo_url.trim() : '';
    if (isLocalUploadPath(billVal) || isLocalUploadPath(receiptVal)) {
      changeRequestsLocal += 1;
      if (sampleIds.length < 20) {
        sampleIds.push({
          collection: 'change_requests',
          id: reqRow._id.toString(),
          field: isLocalUploadPath(billVal) ? 'payload.bill_photo_url' : 'payload.receipt_photo_url',
          value: (billVal || receiptVal).slice(0, 80)
        });
      }
    }
  }

  return {
    expenses_with_photo: expenses.length,
    expenses_local_paths: expensesLocal,
    expenses_data_urls: expensesData,
    sales_with_photo: sales.length,
    sales_local_paths: salesLocal,
    sales_data_urls: salesData,
    change_requests_local_paths: changeRequestsLocal,
    total_local_path_docs: expensesLocal + salesLocal + changeRequestsLocal,
    migrated_count: migratedCount,
    sample_ids: sampleIds
  };
}

async function runCli() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGODB_URI);
  try {
    const report = await inspectAndMigrateUploadPaths({ apply });
    logger.info(report, 'Upload path audit report');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  process.argv[1].replace(/\\/g, '/').endsWith('migrate-uploads.ts');

if (isEntrypoint) {
  void runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

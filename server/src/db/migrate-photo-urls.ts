import mongoose from 'mongoose';
import { env } from '../config/env.js';
import Attendance from './models/Attendance.js';
import ChangeRequest from './models/ChangeRequest.js';
import Expense from './models/Expense.js';
import Sale from './models/Sale.js';
import SprayLog from './models/SprayLog.js';

const LOCAL_HOST_URL_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(\/.*)?$/i;

/**
 * Convert an absolute localhost / 127.0.0.1 URL into its relative path equivalent.
 * Returns null if the value is already relative or uses a non-local host.
 */
export function toRelativeLocalUploadUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const match = LOCAL_HOST_URL_RE.exec(trimmed);
  if (!match) return null;
  const rawPath = match[1] && match[1].startsWith('/') ? match[1] : `/${match[1] ?? ''}`;
  if (/^\/uploads\/[a-zA-Z0-9_-]+\/(?:bill|receipt|crop|general)\/.+$/i.test(rawPath)) {
    return `/api/v1${rawPath}`;
  }
  return rawPath;
}

export interface PhotoUrlMigrationReport {
  dry_run: boolean;
  expenses_scanned: number;
  expenses_changed: number;
  sales_changed: number;
  attendance_changed: number;
  sprays_changed: number;
  change_requests_changed: number;
  total_changed: number;
  samples: Array<{
    collection: string;
    id: string;
    field: string;
    before: string;
    after: string;
  }>;
}

export async function migrateLocalPhotoUrls(
  options: { dryRun?: boolean } = {}
): Promise<PhotoUrlMigrationReport> {
  const dryRun = Boolean(options.dryRun);
  const samples: PhotoUrlMigrationReport['samples'] = [];

  const [expenses, sales, attendances, sprays, requests] = await Promise.all([
    Expense.find({ bill_photo_url: { $regex: /^https?:\/\/(?:127\.0\.0\.1|localhost)/i } })
      .select('_id bill_photo_url')
      .lean(),
    Sale.find({ receipt_photo_url: { $regex: /^https?:\/\/(?:127\.0\.0\.1|localhost)/i } })
      .select('_id receipt_photo_url')
      .lean(),
    Attendance.find({ photo_url: { $regex: /^https?:\/\/(?:127\.0\.0\.1|localhost)/i } })
      .select('_id photo_url')
      .lean(),
    SprayLog.find({ photo_url: { $regex: /^https?:\/\/(?:127\.0\.0\.1|localhost)/i } })
      .select('_id photo_url')
      .lean(),
    ChangeRequest.find({
      $or: [
        { 'payload.bill_photo_url': { $regex: /^https?:\/\/(?:127\.0\.0\.1|localhost)/i } },
        { 'payload.receipt_photo_url': { $regex: /^https?:\/\/(?:127\.0\.0\.1|localhost)/i } },
        { 'payload.photo_url': { $regex: /^https?:\/\/(?:127\.0\.0\.1|localhost)/i } }
      ]
    })
      .select('_id payload')
      .lean()
  ]);

  let expensesChanged = 0;
  for (const exp of expenses) {
    const before = String(exp.bill_photo_url ?? '');
    const after = toRelativeLocalUploadUrl(before);
    if (!after || after === before) continue;
    expensesChanged += 1;
    if (samples.length < 20) {
      samples.push({
        collection: 'expenses',
        id: exp._id.toString(),
        field: 'bill_photo_url',
        before,
        after
      });
    }
    if (!dryRun) {
      await Expense.updateOne({ _id: exp._id }, { $set: { bill_photo_url: after } });
    }
  }

  let salesChanged = 0;
  for (const sale of sales) {
    const before = String(sale.receipt_photo_url ?? '');
    const after = toRelativeLocalUploadUrl(before);
    if (!after || after === before) continue;
    salesChanged += 1;
    if (samples.length < 20) {
      samples.push({
        collection: 'sales',
        id: sale._id.toString(),
        field: 'receipt_photo_url',
        before,
        after
      });
    }
    if (!dryRun) {
      await Sale.updateOne({ _id: sale._id }, { $set: { receipt_photo_url: after } });
    }
  }

  let attendanceChanged = 0;
  for (const row of attendances) {
    const before = String(row.photo_url ?? '');
    const after = toRelativeLocalUploadUrl(before);
    if (!after || after === before) continue;
    attendanceChanged += 1;
    if (samples.length < 20) {
      samples.push({
        collection: 'attendance',
        id: row._id.toString(),
        field: 'photo_url',
        before,
        after
      });
    }
    if (!dryRun) {
      await Attendance.updateOne({ _id: row._id }, { $set: { photo_url: after } });
    }
  }

  let spraysChanged = 0;
  for (const spray of sprays) {
    const before = String(spray.photo_url ?? '');
    const after = toRelativeLocalUploadUrl(before);
    if (!after || after === before) continue;
    spraysChanged += 1;
    if (samples.length < 20) {
      samples.push({
        collection: 'spray_logs',
        id: spray._id.toString(),
        field: 'photo_url',
        before,
        after
      });
    }
    if (!dryRun) {
      await SprayLog.updateOne({ _id: spray._id }, { $set: { photo_url: after } });
    }
  }

  let changeRequestsChanged = 0;
  for (const reqRow of requests) {
    const payload = (reqRow.payload ?? {}) as Record<string, unknown>;
    const setFields: Record<string, string> = {};
    for (const fieldName of ['bill_photo_url', 'receipt_photo_url', 'photo_url']) {
      const before = typeof payload[fieldName] === 'string' ? String(payload[fieldName]) : '';
      const after = before ? toRelativeLocalUploadUrl(before) : null;
      if (after && after !== before) {
        setFields[`payload.${fieldName}`] = after;
        if (samples.length < 20) {
          samples.push({
            collection: 'change_requests',
            id: reqRow._id.toString(),
            field: `payload.${fieldName}`,
            before,
            after
          });
        }
      }
    }
    if (Object.keys(setFields).length > 0) {
      changeRequestsChanged += 1;
      if (!dryRun) {
        await ChangeRequest.updateOne({ _id: reqRow._id }, { $set: setFields });
      }
    }
  }

  const totalChanged =
    expensesChanged + salesChanged + attendanceChanged + spraysChanged + changeRequestsChanged;

  return {
    dry_run: dryRun,
    expenses_scanned: expenses.length,
    expenses_changed: expensesChanged,
    sales_changed: salesChanged,
    attendance_changed: attendanceChanged,
    sprays_changed: spraysChanged,
    change_requests_changed: changeRequestsChanged,
    total_changed: totalChanged,
    samples
  };
}

async function runCli() {
  const dryRun = process.argv.includes('--dry-run');
  await mongoose.connect(env.MONGODB_URI);
  try {
    const report = await migrateLocalPhotoUrls({ dryRun });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  process.argv[1].replace(/\\/g, '/').endsWith('migrate-photo-urls.ts');

if (isEntrypoint) {
  void runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

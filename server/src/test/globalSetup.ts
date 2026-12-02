import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { assertTestDbName } from './dbGuard.js';
import globalTeardown, { setMemoryServer } from './globalTeardown.js';

// Register every Mongoose model once so syncIndexes runs upfront in globalSetup.
import '../db/models/Attendance.js';
import '../db/models/AuditLog.js';
import '../db/models/ChangeRequest.js';
import '../db/models/CommodityMaster.js';
import '../db/models/Crop.js';
import '../db/models/CropCycle.js';
import '../db/models/Expense.js';
import '../db/models/ExpenseAllocation.js';
import '../db/models/ExpenseCategory.js';
import '../db/models/Farm.js';
import '../db/models/MandiPrice.js';
import '../db/models/Notification.js';
import '../db/models/PartnerLedger.js';
import '../db/models/Partnership.js';
import '../db/models/Plot.js';
import '../db/models/Receipt.js';
import '../db/models/Sale.js';
import '../db/models/SplitRule.js';
import '../db/models/User.js';
import '../db/models/UserPlace.js';
import '../db/models/Village.js';
import '../db/models/WeatherCache.js';
import '../db/models/WorkerPayment.js';

function formatRunTimestamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    '_',
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds())
  ].join('');
}

export default async function globalSetup() {
  const runDbName = assertTestDbName(`krishios_test_${formatRunTimestamp(new Date())}`);
  // Single-node replica set so Mongoose multi-document transactions run identically to production without Atlas latency.
  const mongoServer = await MongoMemoryReplSet.create({
    replSet: { count: 1 }
  });
  setMemoryServer(mongoServer);

  const uri = mongoServer.getUri();
  process.env.VITEST_TEST_DB_NAME = runDbName;
  process.env.VITEST_MONGODB_URI = uri;

  console.log(`[vitest] Started local MongoMemoryReplSet at ${uri}`);
  console.log(`[vitest] Resolved test database: ${runDbName}`);

  await mongoose.connect(uri, { dbName: runDbName, autoIndex: false });
  try {
    assertTestDbName(mongoose.connection.db?.databaseName);
    await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
  } finally {
    await mongoose.disconnect();
  }

  return globalTeardown;
}

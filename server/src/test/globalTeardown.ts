import mongoose from 'mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { assertTestDbName } from './dbGuard.js';

let activeMemoryServer: MongoMemoryReplSet | null = null;

export function setMemoryServer(server: MongoMemoryReplSet): void {
  activeMemoryServer = server;
}

export default async function globalTeardown(): Promise<void> {
  const uri = process.env.VITEST_MONGODB_URI?.trim();
  const dbName = assertTestDbName(process.env.VITEST_TEST_DB_NAME?.trim());
  if (!uri) {
    throw new Error('Missing VITEST_MONGODB_URI during globalTeardown.');
  }

  try {
    await mongoose.connect(uri, { dbName, autoIndex: false });
    const actualDb = assertTestDbName(mongoose.connection.db?.databaseName);
    await mongoose.connection.dropDatabase();
    console.log(`[vitest] Dropped test database: ${actualDb}`);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (activeMemoryServer) {
      await activeMemoryServer.stop();
      activeMemoryServer = null;
      console.log('[vitest] Stopped local MongoMemoryReplSet');
    }
  }
}

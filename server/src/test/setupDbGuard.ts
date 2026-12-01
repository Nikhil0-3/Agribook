import mongoose, { type ConnectOptions } from 'mongoose';
import { assertTestDbName, extractDbNameFromUri } from './dbGuard.js';

const g = globalThis as typeof globalThis & { __krishiosDbGuardInstalled?: boolean };

if (!g.__krishiosDbGuardInstalled) {
  g.__krishiosDbGuardInstalled = true;
  const originalConnect = mongoose.connect.bind(mongoose);
  const originalDisconnect = mongoose.disconnect.bind(mongoose);

  mongoose.connect = (async (uri: string, options?: ConnectOptions) => {
    if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(uri)) {
      throw new Error(`Refusing non-local test MongoDB URI: ${uri}`);
    }
    const requestedDb = options?.dbName?.trim() || extractDbNameFromUri(uri);
    const safeDbName = assertTestDbName(requestedDb);
    const conn = await originalConnect(uri, { ...options, dbName: safeDbName });
    const actualDb = assertTestDbName(mongoose.connection.db?.databaseName);
    if (actualDb !== safeDbName) {
      await originalDisconnect();
      throw new Error(
        `Resolved database "${actualDb}" does not match expected test database "${safeDbName}".`
      );
    }
    return conn;
  }) as typeof mongoose.connect;
}

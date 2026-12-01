/**
 * Safety guard ensuring tests can never connect to or drop a non-test database.
 */
export function assertTestDbName(dbName: string | undefined): string {
  if (!dbName || !/^krishios_test/.test(dbName)) {
    throw new Error(
      `Refusing to access non-test database "${dbName ?? ''}". Resolved database name must match /^krishios_test/.`
    );
  }
  return dbName;
}

export function extractDbNameFromUri(uri: string): string | undefined {
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
  return match?.[1]?.trim() || undefined;
}

export function getTestDbConfig(): { uri: string; dbName: string } {
  const uri = process.env.VITEST_MONGODB_URI?.trim();
  const dbName = assertTestDbName(process.env.VITEST_TEST_DB_NAME?.trim());
  if (!uri) {
    throw new Error('Missing VITEST_MONGODB_URI from test globalSetup.');
  }
  return { uri, dbName };
}

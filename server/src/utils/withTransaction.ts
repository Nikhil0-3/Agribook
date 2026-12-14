import mongoose, { type ClientSession } from 'mongoose';

/**
 * Runs a database callback inside a MongoDB multi-document transaction via
 * session.withTransaction(), relying on the driver for automatic commit,
 * abort on error, and TransientTransactionError retries.
 */
export async function withTransaction<T>(
  fn: (session: ClientSession) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

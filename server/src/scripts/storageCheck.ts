import http from 'http';
import path from 'path';
import axios from 'axios';
import express from 'express';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getActiveStorageDriver } from '../services/storage.service.js';

// Minimal valid 1x1 JPEG image bytes
const TINY_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08,
  0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27, 0x20,
  0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27,
  0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xc4, 0x00, 0x14,
  0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff,
  0xd9
]);

function formatProviderError(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    const rawData = err.response?.data as unknown;
    let bodyText = '';
    if (Buffer.isBuffer(rawData)) {
      bodyText = rawData.toString('utf8');
    } else if (rawData instanceof ArrayBuffer) {
      bodyText = Buffer.from(rawData).toString('utf8');
    } else if (typeof rawData === 'string') {
      bodyText = rawData;
    } else if (rawData !== undefined) {
      bodyText = JSON.stringify(rawData);
    }
    return `HTTP ${status ?? 'ERR'} ${err.message}${bodyText ? `\nProvider body:\n${bodyText}` : ''}`;
  }
  return err instanceof Error ? err.message : String(err);
}

async function main() {
  const driver = getActiveStorageDriver();
  const key = `storage-check/${Date.now()}-probe.jpg`;
  let ephemeralServer: http.Server | null = null;
  let localBaseUrl = '';

  if (driver.name === 'local' && !env.UPLOAD_PUBLIC_BASE_URL) {
    const app = express();
    app.use('/api/v1/uploads', express.static(path.resolve(env.UPLOAD_DIR)));
    ephemeralServer = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = ephemeralServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : env.PORT;
    localBaseUrl = `http://127.0.0.1:${port}`;
  }

  let uploadedKey: string | null = null;
  try {
    logger.info({ driver: driver.name }, 'Storage check starting');

    const putRes = await driver.putObject({
      key,
      body: TINY_JPEG_BYTES,
      contentType: 'image/jpeg'
    });
    uploadedKey = putRes.key;
    const probeUrl = /^https?:\/\//i.test(putRes.url)
      ? putRes.url
      : `${localBaseUrl}${putRes.url.startsWith('/') ? '' : '/'}${putRes.url}`;
    logger.info(
      { key: putRes.key, bytes: putRes.size_bytes, url: putRes.url },
      '1. Storage PUT succeeded'
    );

    const headRes = await axios.head(probeUrl, { timeout: 15000 });
    logger.info(
      {
        status: headRes.status,
        content_type: headRes.headers['content-type'] ?? '',
        content_length: headRes.headers['content-length'] ?? ''
      },
      '2. Storage HEAD succeeded'
    );

    const getRes = await axios.get<ArrayBuffer>(probeUrl, {
      responseType: 'arraybuffer',
      timeout: 15000
    });
    const fetchedBuf = Buffer.from(getRes.data);
    if (!fetchedBuf.equals(TINY_JPEG_BYTES)) {
      throw new Error(
        `Fetched bytes mismatch: expected ${TINY_JPEG_BYTES.length} bytes, got ${fetchedBuf.length}`
      );
    }
    logger.info(
      { status: getRes.status, bytes: fetchedBuf.length },
      '3. Storage GET succeeded with exact byte match'
    );

    await driver.deleteObject(putRes.key);
    uploadedKey = null;
    logger.info({ key: putRes.key }, '4. Storage DELETE succeeded');

    let postDeleteStatus: number | string = 'ERR';
    try {
      const checkAfterDelete = await axios.head(probeUrl, { timeout: 15000 });
      postDeleteStatus = checkAfterDelete.status;
    } catch (err) {
      postDeleteStatus = axios.isAxiosError(err) ? (err.response?.status ?? 'ERR') : 'ERR';
    }
    logger.info({ status: postDeleteStatus }, '5. Post-DELETE HEAD checked');

    if (driver.name === 'local') {
      logger.info(
        { driver: driver.name },
        'PASS (local driver): All checks passed. Real S3/R2/B2 bucket check outstanding.'
      );
    } else {
      logger.info({ driver: driver.name }, 'PASS (s3 driver): Real provider storage round-trip verified.');
    }
  } catch (err) {
    logger.error({ driver: driver.name, err: formatProviderError(err) }, 'FAIL: Storage check failed');
    if (uploadedKey) {
      try {
        await driver.deleteObject(uploadedKey);
      } catch {
        // best-effort cleanup
      }
    }
    process.exitCode = 1;
  } finally {
    if (ephemeralServer) {
      await new Promise<void>((resolve) => ephemeralServer?.close(() => resolve()));
    }
  }
}

void main();

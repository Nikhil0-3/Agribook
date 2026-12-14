import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export type UploadKind = 'bill' | 'receipt' | 'crop' | 'general';

export interface StoragePutResult {
  key: string;
  url: string;
  driver: 'local' | 's3';
  content_type: string;
  size_bytes: number;
}

export interface StorageDriver {
  readonly name: 'local' | 's3';
  putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
    requestOrigin?: string;
  }): Promise<StoragePutResult>;
  deleteObject(key: string): Promise<void>;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

export function isDataImageUrl(value: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(value.trim());
}

export function isProtectedUploadPath(value: string): boolean {
  const trimmed = value.trim();
  return /^\/(?:api\/v1\/)?uploads\/[a-zA-Z0-9_-]+\/(?:bill|receipt|crop|general)\/[a-zA-Z0-9._-]+$/i.test(
    trimmed
  );
}

export function extractUploadKeyFromUrl(value: string): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  const match = /\/(?:api\/v1\/)?uploads\/([a-zA-Z0-9_-]+\/(?:bill|receipt|crop|general)\/[a-zA-Z0-9._-]+)(?:[?#]|$)/i.exec(
    trimmed
  );
  return match?.[1] ?? '';
}

const VALID_UPLOAD_KINDS = new Set<string>(['bill', 'receipt', 'crop', 'general']);
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

export async function resolveLocalUploadFile(params: {
  farmId: string;
  kind: string;
  filename: string;
  callerFarmId: string | null;
  callerRole: string;
  uploadDir?: string;
}): Promise<{ filePath: string; key: string }> {
  const farmId = params.farmId.trim();
  const kind = params.kind.trim();
  const filename = params.filename.trim();

  if (
    !SAFE_SEGMENT_RE.test(farmId) ||
    !VALID_UPLOAD_KINDS.has(kind) ||
    !SAFE_SEGMENT_RE.test(filename) ||
    filename.includes('..')
  ) {
    throw new AppError(404, 'NOT_FOUND', 'File not found');
  }

  if (params.callerRole !== 'superadmin' && (!params.callerFarmId || farmId !== params.callerFarmId)) {
    throw new AppError(404, 'NOT_FOUND', 'File not found');
  }

  const baseDir = path.resolve(params.uploadDir ?? (process.env.UPLOAD_DIR?.trim() || env.UPLOAD_DIR));
  const key = `${farmId}/${kind}/${filename}`;
  const targetPath = path.resolve(baseDir, farmId, kind, filename);
  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new AppError(404, 'NOT_FOUND', 'File not found');
  }

  try {
    const stat = await fs.promises.stat(targetPath);
    if (!stat.isFile()) {
      throw new AppError(404, 'NOT_FOUND', 'File not found');
    }
  } catch {
    throw new AppError(404, 'NOT_FOUND', 'File not found');
  }

  return { filePath: targetPath, key };
}

export function isLocalUploadPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || isHttpUrl(trimmed) || isDataImageUrl(trimmed)) {
    return false;
  }
  return true;
}

function resolveExtension(originalName: string, mimeType: string): string {
  const cleanExt = path.extname(originalName).replace(/^\./, '').toLowerCase();
  if (cleanExt === 'jpeg' || cleanExt === 'jpg' || cleanExt === 'png' || cleanExt === 'webp' || cleanExt === 'gif') {
    return cleanExt === 'jpeg' ? 'jpg' : cleanExt;
  }
  return MIME_TO_EXT[mimeType.toLowerCase()] ?? 'jpg';
}

function hmacSha256(key: Buffer | string, message: string): Buffer {
  return crypto.createHmac('sha256', key).update(message, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export const DEFAULT_RELATIVE_UPLOAD_PREFIX = '/api/v1/uploads';

export function createLocalStorageDriver(
  uploadDir = env.UPLOAD_DIR,
  publicBase = env.UPLOAD_PUBLIC_BASE_URL,
  routePrefix = DEFAULT_RELATIVE_UPLOAD_PREFIX
): StorageDriver {
  return {
    name: 'local',
    async putObject({ key, body, contentType }) {
      const baseDir = path.resolve(uploadDir);
      const safeKey = key.replace(/^\/+/, '').replace(/\\/g, '/');
      const targetPath = path.resolve(baseDir, safeKey);
      if (!targetPath.startsWith(baseDir + path.sep) && targetPath !== baseDir) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid upload key path');
      }

      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.promises.writeFile(targetPath, body);

      let url: string;
      const trimmedPublicBase = publicBase.trim();
      if (trimmedPublicBase) {
        const cleanPublic = trimmedPublicBase.replace(/\/+$/, '');
        const normalizedBase = cleanPublic.endsWith('/uploads')
          ? cleanPublic
          : `${cleanPublic}/uploads`;
        url = `${normalizedBase}/${safeKey}`;
      } else {
        const cleanPrefix = routePrefix.startsWith('/') ? routePrefix : `/${routePrefix}`;
        const normalizedPrefix = cleanPrefix.replace(/\/+$/, '') || DEFAULT_RELATIVE_UPLOAD_PREFIX;
        url = `${normalizedPrefix}/${safeKey}`;
      }

      return {
        key: safeKey,
        url,
        driver: 'local',
        content_type: contentType,
        size_bytes: body.byteLength
      };
    },
    async deleteObject(key: string) {
      const baseDir = path.resolve(uploadDir);
      const safeKey = key.replace(/^\/+/, '').replace(/\\/g, '/');
      const targetPath = path.resolve(baseDir, safeKey);
      if (!targetPath.startsWith(baseDir + path.sep) && targetPath !== baseDir) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid upload key path');
      }
      try {
        await fs.promises.unlink(targetPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException | null)?.code !== 'ENOENT') {
          throw err;
        }
      }
    }
  };
}

export interface S3DriverConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
  forcePathStyle: boolean;
}

export function getS3ConfigFromEnv(): S3DriverConfig {
  const endpointRaw = process.env.S3_ENDPOINT?.trim() || env.S3_ENDPOINT;
  const region = process.env.S3_REGION?.trim() || env.S3_REGION || 'auto';
  const bucket = process.env.S3_BUCKET?.trim() || env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() || env.S3_SECRET_ACCESS_KEY;
  const publicBaseUrl = process.env.S3_PUBLIC_BASE_URL?.trim() || env.S3_PUBLIC_BASE_URL;
  const forcePathStyleRaw = process.env.S3_FORCE_PATH_STYLE?.trim();
  const forcePathStyle =
    forcePathStyleRaw !== undefined
      ? forcePathStyleRaw.toLowerCase() !== 'false'
      : env.S3_FORCE_PATH_STYLE;

  return {
    endpoint: endpointRaw,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl,
    forcePathStyle
  };
}

function signS3Request(params: {
  method: 'PUT' | 'DELETE';
  config: S3DriverConfig;
  safeKey: string;
  payloadHash: string;
}): {
  targetUrl: URL;
  encodedKey: string;
  host: string;
  amzDate: string;
  authorization: string;
} {
  const encodedKey = params.safeKey
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  const rawEndpoint =
    params.config.endpoint || `https://s3.${params.config.region}.amazonaws.com`;
  const parsedEndpoint = new URL(rawEndpoint.replace(/\/+$/, ''));
  const basePath = parsedEndpoint.pathname.replace(/\/+$/, '');

  const targetUrl = new URL(parsedEndpoint.toString());
  if (params.config.forcePathStyle) {
    targetUrl.pathname = `${basePath}/${encodeURIComponent(params.config.bucket)}/${encodedKey}`;
  } else {
    targetUrl.hostname = `${params.config.bucket}.${parsedEndpoint.hostname}`;
    targetUrl.pathname = `${basePath}/${encodedKey}`;
  }

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = targetUrl.host;

  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${params.payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    params.method,
    targetUrl.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    params.payloadHash
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.config.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${params.config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return { targetUrl, encodedKey, host, amzDate, authorization };
}

/**
 * S3-compatible uploader signed with AWS Signature Version 4 (works with AWS S3,
 * Cloudflare R2, Backblaze B2, and local S3-compatible servers without extra SDK bloat).
 */
export function createS3StorageDriver(config: S3DriverConfig = getS3ConfigFromEnv()): StorageDriver {
  const assertConfig = () => {
    if (!config.bucket || !config.accessKeyId || !config.secretAccessKey) {
      throw new AppError(
        500,
        'STORAGE_NOT_CONFIGURED',
        'S3 storage driver requires S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY'
      );
    }
  };

  return {
    name: 's3',
    async putObject({ key, body, contentType }) {
      assertConfig();
      const safeKey = key.replace(/^\/+/, '').replace(/\\/g, '/');
      const payloadHash = sha256Hex(body);
      const signed = signS3Request({ method: 'PUT', config, safeKey, payloadHash });

      await axios.put(signed.targetUrl.toString(), body, {
        headers: {
          Host: signed.host,
          'Content-Type': contentType,
          'Content-Length': body.byteLength,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': signed.amzDate,
          Authorization: signed.authorization
        },
        maxBodyLength: Infinity,
        timeout: 15000
      });

      const publicBase = config.publicBaseUrl.replace(/\/+$/, '');
      const publicUrl = publicBase ? `${publicBase}/${signed.encodedKey}` : signed.targetUrl.toString();

      return {
        key: safeKey,
        url: publicUrl,
        driver: 's3',
        content_type: contentType,
        size_bytes: body.byteLength
      };
    },
    async deleteObject(key: string) {
      assertConfig();
      const safeKey = key.replace(/^\/+/, '').replace(/\\/g, '/');
      const payloadHash = sha256Hex('');
      const signed = signS3Request({ method: 'DELETE', config, safeKey, payloadHash });

      await axios.delete(signed.targetUrl.toString(), {
        headers: {
          Host: signed.host,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': signed.amzDate,
          Authorization: signed.authorization
        },
        timeout: 15000
      });
    }
  };
}

export function getActiveStorageDriver(routePrefix = DEFAULT_RELATIVE_UPLOAD_PREFIX): StorageDriver {
  const rawDriver = (process.env.UPLOAD_DRIVER ?? env.uploadDriver).trim().toLowerCase();
  if (rawDriver === 's3' || rawDriver === 's3-compatible') {
    return createS3StorageDriver(getS3ConfigFromEnv());
  }
  const uploadDir = process.env.UPLOAD_DIR?.trim() || env.UPLOAD_DIR;
  const publicBase = process.env.UPLOAD_PUBLIC_BASE_URL?.trim() || env.UPLOAD_PUBLIC_BASE_URL;
  return createLocalStorageDriver(uploadDir, publicBase, routePrefix);
}

export async function uploadPhotoBuffer(params: {
  buffer: Buffer;
  originalName?: string;
  mimeType: string;
  kind?: UploadKind;
  farmId?: string | null;
  requestOrigin?: string;
  routePrefix?: string;
}): Promise<StoragePutResult> {
  const maxBytes = 10 * 1024 * 1024;
  if (params.buffer.byteLength <= 0 || params.buffer.byteLength > maxBytes) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Image must be between 1 byte and 10 MB');
  }

  const ext = resolveExtension(params.originalName ?? 'photo.jpg', params.mimeType);
  const contentType = params.mimeType.startsWith('image/')
    ? params.mimeType
    : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  const kind = params.kind ?? 'general';
  const scopePrefix = params.farmId ? params.farmId.replace(/[^a-zA-Z0-9_-]/g, '') : 'shared';
  const key = `${scopePrefix}/${kind}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

  const driver = getActiveStorageDriver(params.routePrefix);
  return driver.putObject({
    key,
    body: params.buffer,
    contentType,
    requestOrigin: params.requestOrigin
  });
}

export async function normalizeStoredPhotoUpload(
  rawValue: string | undefined,
  opts: {
    rawKey?: string;
    kind: UploadKind;
    farmId?: string | null;
    requestOrigin?: string;
    routePrefix?: string;
  }
): Promise<{
  url: string;
  key: string;
  driver?: 'local' | 's3';
  content_type?: string;
  size_bytes?: number;
}> {
  const trimmed = (rawValue ?? '').trim();
  const providedKey = (opts.rawKey ?? '').trim().replace(/^\/+/, '');
  if (!trimmed) {
    return { url: '', key: '' };
  }

  if (isHttpUrl(trimmed) || isProtectedUploadPath(trimmed)) {
    const derivedKey = providedKey || extractUploadKeyFromUrl(trimmed);
    if (derivedKey && opts.farmId && derivedKey.includes('/')) {
      const keyFarm = derivedKey.split('/')[0] ?? '';
      if (keyFarm && keyFarm !== 'shared' && keyFarm !== opts.farmId) {
        throw new AppError(404, 'NOT_FOUND', 'Uploaded photo not found');
      }
    }
    return { url: trimmed, key: derivedKey };
  }

  const dataMatch = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(
    trimmed
  );
  if (dataMatch) {
    const mimeType = dataMatch[1]!.toLowerCase();
    const base64Body = dataMatch[2]!;
    const buffer = Buffer.from(base64Body, 'base64');
    const uploaded = await uploadPhotoBuffer({
      buffer,
      mimeType,
      originalName: `upload.${MIME_TO_EXT[mimeType] ?? 'jpg'}`,
      kind: opts.kind,
      farmId: opts.farmId,
      requestOrigin: opts.requestOrigin,
      routePrefix: opts.routePrefix ?? '/api/v1/uploads'
    });
    return uploaded;
  }

  throw new AppError(
    400,
    'VALIDATION_FAILED',
    'Photo URL must be an uploaded /api/v1/uploads path or public http(s) URL, never a local filesystem path',
    { photo_url: 'Use POST /api/v1/uploads to obtain an upload URL' }
  );
}

export async function normalizeStoredPhotoUrl(
  rawValue: string | undefined,
  opts: {
    kind: UploadKind;
    farmId?: string | null;
    requestOrigin?: string;
    routePrefix?: string;
  }
): Promise<string> {
  const result = await normalizeStoredPhotoUpload(rawValue, opts);
  return result.url;
}

import { Router } from 'express';
import { z } from 'zod';
import { getScope } from '../db/scope.js';
import { authenticate } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { assertPlanLimit } from '../services/plan.service.js';
import {
  normalizeStoredPhotoUpload,
  resolveLocalUploadFile,
  uploadPhotoBuffer,
  type UploadKind
} from '../services/storage.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const base64UploadSchema = z.object({
  data_url: z.string().trim().min(1, 'data_url or file is required'),
  kind: z.enum(['bill', 'receipt', 'crop', 'general']).optional().default('general')
});

export const serveFarmScopedUpload = asyncHandler(async (req, res) => {
  const scope = getScope(req);
  const { filePath } = await resolveLocalUploadFile({
    farmId: String(req.params.farmId ?? ''),
    kind: String(req.params.kind ?? ''),
    filename: String(req.params.filename ?? ''),
    callerFarmId: scope.farmId ?? '',
    callerRole: scope.role
  });
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(filePath);
});

router.get('/:farmId/:kind/:filename', serveFarmScopedUpload);

router.post(
  '/',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    await assertPlanLimit({ farmId: scope.farmId, limitName: 'photos' });
    const rawKind = typeof req.body?.kind === 'string' ? req.body.kind : 'general';
    const kind: UploadKind =
      rawKind === 'bill' || rawKind === 'receipt' || rawKind === 'crop' ? rawKind : 'general';

    if (req.file) {
      const uploaded = await uploadPhotoBuffer({
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        kind,
        farmId: scope.farmId,
        routePrefix: '/api/v1/uploads'
      });
      ok(res, uploaded, undefined, 201);
      return;
    }

    const body = base64UploadSchema.parse(req.body);
    if (!body.data_url.startsWith('data:image/')) {
      throw new AppError(400, 'VALIDATION_FAILED', 'data_url must be a base64 image data URL');
    }
    const uploaded = await normalizeStoredPhotoUpload(body.data_url, {
      kind: body.kind,
      farmId: scope.farmId,
      routePrefix: '/api/v1/uploads'
    });
    if (!uploaded.url) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Image upload payload is empty');
    }
    ok(
      res,
      {
        key: uploaded.key,
        url: uploaded.url,
        driver:
          uploaded.driver ??
          ((process.env.UPLOAD_DRIVER ?? 'local').trim().toLowerCase().startsWith('s3')
            ? 's3'
            : 'local'),
        content_type: uploaded.content_type ?? 'image/jpeg',
        size_bytes: uploaded.size_bytes ?? 0
      },
      undefined,
      201
    );
  })
);

export default router;

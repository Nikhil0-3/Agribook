import { Router } from 'express';
import { z } from 'zod';
import { getScope } from '../db/scope.js';
import { authenticate } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { assertPlanLimit } from '../services/plan.service.js';
import {
  normalizeStoredPhotoUrl,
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

function resolveRequestOrigin(req: Parameters<typeof getScope>[0]): string {
  const host = req.get('x-forwarded-host') || req.get('host');
  if (!host) return '';
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  return `${proto.split(',')[0]!.trim()}://${host.split(',')[0]!.trim()}`;
}

router.post(
  '/',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    await assertPlanLimit({ farmId: scope.farmId, limitName: 'photos' });
    const requestOrigin = resolveRequestOrigin(req);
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
        requestOrigin
      });
      ok(res, uploaded, undefined, 201);
      return;
    }

    const body = base64UploadSchema.parse(req.body);
    const url = await normalizeStoredPhotoUrl(body.data_url, {
      kind: body.kind,
      farmId: scope.farmId,
      requestOrigin
    });
    if (!url) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Image upload payload is empty');
    }
    ok(
      res,
      {
        url,
        driver: (process.env.UPLOAD_DRIVER ?? 'local').trim().toLowerCase().startsWith('s3')
          ? 's3'
          : 'local'
      },
      undefined,
      201
    );
  })
);

export default router;

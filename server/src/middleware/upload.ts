import path from 'path';
import multer from 'multer';

const ALLOWED_IMAGE_RE = /jpeg|jpg|png|gif|webp/;

const fileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  const extValid = ALLOWED_IMAGE_RE.test(path.extname(file.originalname).toLowerCase());
  const mimeParts = file.mimetype.split('/');
  const mimeSub = mimeParts[1] ?? '';
  const mimeValid = ALLOWED_IMAGE_RE.test(mimeSub.toLowerCase());
  cb(null, extValid || mimeValid);
};

export const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }
});

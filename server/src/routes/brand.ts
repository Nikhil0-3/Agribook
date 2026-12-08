import { Router } from 'express';
import { getBrandLogoBuffer } from '../utils/brandAssets.js';

const router = Router();

router.get('/logo.png', (_req, res) => {
  const logo = getBrandLogoBuffer();
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.send(logo);
});

export default router;

import { Router } from 'express';
import { z } from 'zod';
import { getAssistantEnvConfig } from '../config/env.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { assistantLimiter } from '../middleware/rateLimit.js';
import { askAssistantWithStreaming } from '../services/assistant.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const askSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(500, 'Question is too long')
});

// Hide the entire route group (404) whenever ASSISTANT_API_KEY is empty.
router.use((_req, _res, next) => {
  if (!getAssistantEnvConfig().enabled) {
    next('router');
    return;
  }
  next();
});

router.post(
  '/ask',
  authenticate,
  authorize('owner', 'partner'),
  assistantLimiter,
  asyncHandler(async (req, res) => {
    const { question } = askSchema.parse(req.body);

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    await askAssistantWithStreaming({
      req,
      question,
      signal: abortController.signal,
      onEvent: (ev) => {
        if (res.writableEnded || abortController.signal.aborted) return;
        res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
      }
    });

    if (!res.writableEnded) {
      res.end();
    }
  })
);

export default router;

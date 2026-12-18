import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize } from '../middleware/auth.js';
import { assistantLimiter } from '../middleware/rateLimit.js';
import { askAssistantQuery, askAssistantWithStreaming } from '../services/assistant.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();

const askSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(500, 'Question is too long'),
  lang: z.enum(['en', 'mr', 'hi']).optional()
});

router.post(
  '/query',
  authenticate,
  authorize('owner', 'partner'),
  assistantLimiter,
  asyncHandler(async (req, res) => {
    const { question, lang } = askSchema.parse(req.body);
    const result = await askAssistantQuery({ req, question, language: lang });
    ok(res, result);
  })
);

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

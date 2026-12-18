import type { NextFunction, Request, Response } from 'express';
import { recordAudit } from '../services/auditService.js';
import { trackBackgroundTask } from '../utils/shutdownState.js';

export function auditLogger(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);

  res.json = (body: unknown): Response => {
    res.json = originalJson;

    if (res.statusCode >= 200 && res.statusCode < 300) {
      let entityId: string | null = null;
      let afterPayload: unknown = null;

      if (body && typeof body === 'object') {
        const outer = body as Record<string, unknown>;
        const inner =
          outer.data && typeof outer.data === 'object'
            ? (outer.data as Record<string, unknown>)
            : outer;

        afterPayload = inner;
        if (typeof inner.id === 'string') {
          entityId = inner.id;
        } else if (inner._id !== undefined && inner._id !== null) {
          entityId = String(inner._id);
        }
      }

      const pathOnly = req.originalUrl.split('?')[0] ?? '';
      const parts = pathOnly.split('/').filter(Boolean);
      const entity = parts[2] ?? parts[1] ?? 'unknown';

      if (!entityId && parts[3]) {
        entityId = parts[3];
      }

      void trackBackgroundTask(
        recordAudit({
          farmId: req.scope?.farmId ?? null,
          userId: req.scope?.userId ?? null,
          impersonatedBy: req.scope?.impersonatedBy ?? null,
          impersonationReason: req.scope?.impersonationReason ?? null,
          action: `${req.method}_${entity.toUpperCase()}`,
          entity,
          entityId,
          after: afterPayload ?? req.body,
          source: req.scope?.role === 'partner' ? 'partner' : '',
          ip: req.ip,
          userAgent: req.get('user-agent') ?? ''
        })
      );
    }

    return originalJson(body);
  };

  next();
}

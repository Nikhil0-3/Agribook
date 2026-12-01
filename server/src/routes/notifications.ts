import { Router } from 'express';
import { getScope } from '../db/scope.js';
import { authenticate } from '../middleware/auth.js';
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead
} from '../services/notification.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { buildMeta, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const { page, limit } = parsePagination(req);
    const unreadOnly = req.query.unread_only === 'true';
    const result = await listUserNotifications(scope.userId, { page, limit, unreadOnly });
    ok(
      res,
      {
        items: result.items,
        unread_count: result.unread_count
      },
      buildMeta(result.page, result.limit, result.total)
    );
  })
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await markAllNotificationsRead(scope.userId);
    ok(res, result);
  })
);

router.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await markNotificationRead(scope.userId, String(req.params.id ?? ''));
    ok(res, result);
  })
);

export default router;

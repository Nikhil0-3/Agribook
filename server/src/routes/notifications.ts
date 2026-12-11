import { Router } from 'express';
import { z } from 'zod';
import { getScope } from '../db/scope.js';
import { authenticate } from '../middleware/auth.js';
import {
  getUserNotificationPreferences,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateUserNotificationPreferences
} from '../services/notification.service.js';
import {
  getPushStatus,
  recordPushInteraction,
  sendTestPushNotification,
  setPushRemindersPreference,
  subscribePushDevice,
  unsubscribePushDevice
} from '../services/push.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { buildMeta, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const subscribePushSchema = z.object({
  endpoint: z.string().trim().url('Valid push endpoint URL is required'),
  keys: z.object({
    p256dh: z.string().trim().min(1, 'p256dh key is required'),
    auth: z.string().trim().min(1, 'auth key is required')
  })
});

const pushPrefsSchema = z.object({
  enabled: z.boolean()
});

const unsubscribeSchema = z.object({
  endpoint: z.string().trim().optional()
});

const notificationPreferencesSchema = z.object({
  channels: z
    .object({
      in_app: z.boolean().optional(),
      push: z.boolean().optional(),
      whatsapp_share: z.boolean().optional()
    })
    .optional(),
  events: z
    .object({
      partner_requests: z.boolean().optional(),
      settlements: z.boolean().optional(),
      daily_reminder: z.boolean().optional(),
      overdue_receivables: z.boolean().optional(),
      mandi_alerts: z.boolean().optional()
    })
    .optional()
});

router.get(
  '/preferences',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const prefs = await getUserNotificationPreferences(scope.userId);
    ok(res, prefs);
  })
);

router.patch(
  '/preferences',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = notificationPreferencesSchema.parse(req.body ?? {});
    const prefs = await updateUserNotificationPreferences(scope.userId, body, {
      farmId: scope.farmId,
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, prefs);
  })
);

router.get(
  '/push/status',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const status = await getPushStatus(scope.userId);
    ok(res, status);
  })
);

router.post(
  '/push/subscribe',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = subscribePushSchema.parse(req.body);
    const saved = await subscribePushDevice(scope.userId, scope.farmId, body, {
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, saved, undefined, 201);
  })
);

router.post(
  '/push/unsubscribe',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = unsubscribeSchema.parse(req.body ?? {});
    const result = await unsubscribePushDevice(scope.userId, body.endpoint, {
      farmId: scope.farmId,
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result);
  })
);

router.patch(
  '/push/preferences',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = pushPrefsSchema.parse(req.body);
    const result = await setPushRemindersPreference(scope.userId, body.enabled, {
      farmId: scope.farmId,
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result);
  })
);

router.post(
  '/push/interaction',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    await recordPushInteraction(scope.userId);
    ok(res, { recorded: true });
  })
);

router.post(
  '/push/test',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await sendTestPushNotification(scope.userId);
    ok(res, result);
  })
);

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

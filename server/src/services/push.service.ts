import * as webpush from 'web-push';
import { APP_NAME } from '../config/brand.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import Expense from '../db/models/Expense.js';
import PushSubscription from '../db/models/PushSubscription.js';
import User from '../db/models/User.js';
import { AppError } from '../utils/errors.js';
import { recordAudit } from './auditService.js';
import { assertPlanLimit } from './plan.service.js';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_CONSECUTIVE_IGNORED_PUSH_DAYS = 3;

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export type PushSender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string
) => Promise<unknown>;

let vapidConfigured = false;

export function isPushConfigured(): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

function ensureVapidConfigured(): boolean {
  if (!isPushConfigured()) {
    return false;
  }
  if (!vapidConfigured) {
    webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
    vapidConfigured = true;
  }
  return true;
}

const defaultPushSender: PushSender = async (subscription, payload) => {
  ensureVapidConfigured();
  return webpush.sendNotification(
    {
      endpoint: subscription.endpoint,
      keys: subscription.keys
    },
    payload,
    { TTL: 12 * 60 * 60 }
  );
};

let pushSenderOverride: PushSender | null = null;

export function setPushSenderOverrideForTests(sender: PushSender | null): void {
  pushSenderOverride = sender;
}

function resolvePushSender(explicit?: PushSender): PushSender {
  return explicit ?? pushSenderOverride ?? defaultPushSender;
}

export function formatIstDateString(now = new Date()): string {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getIstAndUtcDayBounds(istDateStr: string): {
  utcDateStart: Date;
  utcDateEnd: Date;
  istUtcStart: Date;
  istUtcEnd: Date;
} {
  const utcDateStart = new Date(`${istDateStr}T00:00:00.000Z`);
  const utcDateEnd = new Date(utcDateStart.getTime() + DAY_MS);
  const istUtcStart = new Date(utcDateStart.getTime() - IST_OFFSET_MS);
  const istUtcEnd = new Date(istUtcStart.getTime() + DAY_MS);
  return { utcDateStart, utcDateEnd, istUtcStart, istUtcEnd };
}

export function getDailyReminderCopy(
  language: string,
  istDateStr: string
): PushNotificationPayload {
  if (language === 'mr') {
    return {
      title: `${APP_NAME} — आजचा खर्च नोंदवला का?`,
      body: 'आज कोणताही खर्च नोंदवलेला नाही. उघडून नोंद करण्यासाठी टॅप करा.',
      url: '/expenses?push_interacted=1',
      tag: `daily-reminder-${istDateStr}`
    };
  }
  return {
    title: `${APP_NAME} — Any farm expenses today?`,
    body: "You haven't recorded any expenses today. Tap to log in seconds.",
    url: '/expenses?push_interacted=1',
    tag: `daily-reminder-${istDateStr}`
  };
}

export function getTestPushCopy(language: string): PushNotificationPayload {
  if (language === 'mr') {
    return {
      title: `${APP_NAME} — चाचणी सूचना`,
      body: 'तुमच्या डिव्हाइसवर मोफत वेब पुश स्मरणपत्रे सुरू आहेत.',
      url: '/settings?push_interacted=1',
      tag: 'agribook-push-test'
    };
  }
  return {
    title: `${APP_NAME} — Test Reminder`,
    body: 'Free Web Push reminders are active on this device.',
    url: '/settings?push_interacted=1',
    tag: 'agribook-push-test'
  };
}

export async function getPushStatus(userId: string) {
  const [user, subscriptions] = await Promise.all([
    User.findById(userId)
      .select('push_reminders_enabled push_consecutive_ignored push_last_reminder_date push_last_interaction_at')
      .lean(),
    PushSubscription.find({ user_id: userId }).sort({ created_at: -1 }).lean()
  ]);

  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const ignored = Number(user.push_consecutive_ignored ?? 0);
  const enabled = user.push_reminders_enabled !== false;

  return {
    vapid_public_key: env.VAPID_PUBLIC_KEY,
    push_configured: isPushConfigured(),
    push_reminders_enabled: enabled,
    consecutive_ignored_count: ignored,
    paused_for_inactivity: enabled && ignored >= MAX_CONSECUTIVE_IGNORED_PUSH_DAYS,
    last_reminder_date: user.push_last_reminder_date ?? '',
    last_interaction_at: user.push_last_interaction_at ?? null,
    subscriptions: subscriptions.map((sub) => ({
      id: sub._id.toString(),
      user_id: sub.user_id.toString(),
      farm_id: sub.farm_id ? sub.farm_id.toString() : null,
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth
      },
      user_agent: sub.user_agent,
      created_at: sub.created_at
    }))
  };
}

export async function subscribePushDevice(
  userId: string,
  farmId: string | null,
  input: { endpoint: string; keys: { p256dh: string; auth: string } },
  meta: { role?: string; ip?: string; userAgent?: string } = {}
) {
  await assertPlanLimit({ farmId, limitName: 'push' });

  const saved = await PushSubscription.findOneAndUpdate(
    { endpoint: input.endpoint.trim() },
    {
      $set: {
        user_id: userId,
        farm_id: farmId ?? null,
        endpoint: input.endpoint.trim(),
        keys: {
          p256dh: input.keys.p256dh.trim(),
          auth: input.keys.auth.trim()
        },
        user_agent: (meta.userAgent ?? '').slice(0, 300)
      }
    },
    { upsert: true, new: true }
  ).lean();

  await User.updateOne(
    { _id: userId },
    {
      $set: {
        push_consecutive_ignored: 0,
        push_last_interaction_at: new Date()
      }
    }
  );

  await recordAudit({
    farmId,
    userId,
    action: 'PUSH_SUBSCRIBE',
    entity: 'push_subscriptions',
    entityId: saved._id.toString(),
    after: {
      endpoint: saved.endpoint,
      user_agent: saved.user_agent
    },
    source: meta.role ?? '',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return {
    id: saved._id.toString(),
    user_id: saved.user_id.toString(),
    farm_id: saved.farm_id ? saved.farm_id.toString() : null,
    endpoint: saved.endpoint,
    keys: {
      p256dh: saved.keys.p256dh,
      auth: saved.keys.auth
    },
    user_agent: saved.user_agent,
    created_at: saved.created_at
  };
}

export async function unsubscribePushDevice(
  userId: string,
  endpoint?: string,
  meta: { farmId?: string | null; role?: string; ip?: string; userAgent?: string } = {}
): Promise<{ removed_count: number }> {
  const query: Record<string, unknown> = { user_id: userId };
  if (endpoint && endpoint.trim()) {
    query.endpoint = endpoint.trim();
  }
  const result = await PushSubscription.deleteMany(query);

  await recordAudit({
    farmId: meta.farmId ?? null,
    userId,
    action: 'PUSH_UNSUBSCRIBE',
    entity: 'push_subscriptions',
    entityId: userId,
    after: { removed_count: result.deletedCount ?? 0 },
    source: meta.role ?? '',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return { removed_count: result.deletedCount ?? 0 };
}

export async function setPushRemindersPreference(
  userId: string,
  enabled: boolean,
  meta: { farmId?: string | null; role?: string; ip?: string; userAgent?: string } = {}
) {
  const update: Record<string, unknown> = {
    push_reminders_enabled: enabled
  };
  if (enabled) {
    update.push_consecutive_ignored = 0;
    update.push_last_interaction_at = new Date();
  }

  const updated = await User.findByIdAndUpdate(userId, { $set: update }, { new: true })
    .select('push_reminders_enabled push_consecutive_ignored push_last_interaction_at')
    .lean();

  if (!updated) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  await recordAudit({
    farmId: meta.farmId ?? null,
    userId,
    action: 'UPDATE_PUSH_PREFERENCES',
    entity: 'users',
    entityId: userId,
    after: { push_reminders_enabled: enabled },
    source: meta.role ?? '',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return {
    push_reminders_enabled: updated.push_reminders_enabled !== false,
    consecutive_ignored_count: Number(updated.push_consecutive_ignored ?? 0),
    paused_for_inactivity: false
  };
}

export async function recordPushInteraction(userId: string): Promise<void> {
  await User.updateOne(
    { _id: userId },
    {
      $set: {
        push_consecutive_ignored: 0,
        push_last_interaction_at: new Date()
      }
    }
  );
}

async function deliverToSubscriptions(
  subscriptions: Array<{
    _id: { toString(): string };
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }>,
  payload: PushNotificationPayload,
  sender: PushSender
): Promise<{ sent: number; failed: number; removed_stale: number }> {
  const jsonPayload = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  let removedStale = 0;

  for (const sub of subscriptions) {
    try {
      await sender(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }
        },
        jsonPayload
      );
      sent += 1;
    } catch (err) {
      const statusCode =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        await PushSubscription.deleteOne({ _id: sub._id });
        removedStale += 1;
      } else {
        failed += 1;
        logger.warn({ err, endpoint: sub.endpoint }, 'Failed delivering Web Push notification');
      }
    }
  }

  return { sent, failed, removed_stale: removedStale };
}

export async function sendPushAlertToUser(
  userId: string,
  payload: PushNotificationPayload
): Promise<{ sent: number }> {
  try {
    if (!ensureVapidConfigured()) return { sent: 0 };
    const subscriptions = await PushSubscription.find({ user_id: userId }).lean();
    if (subscriptions.length === 0) return { sent: 0 };
    const res = await deliverToSubscriptions(subscriptions, payload, defaultPushSender);
    return { sent: res.sent };
  } catch (err) {
    logger.warn({ err, userId }, 'Best-effort security alert push failed');
    return { sent: 0 };
  }
}

export async function sendTestPushNotification(
  userId: string,
  sender?: PushSender
) {
  const activeSender = resolvePushSender(sender);
  if (activeSender === defaultPushSender && !ensureVapidConfigured()) {
    throw new AppError(
      503,
      'PUSH_NOT_CONFIGURED',
      'VAPID keys are not configured on the server'
    );
  }

  const [user, subscriptions] = await Promise.all([
    User.findOne({ _id: userId, is_active: true }).select('language').lean(),
    PushSubscription.find({ user_id: userId }).lean()
  ]);

  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }
  if (subscriptions.length === 0) {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'No push subscription found for this account on any device'
    );
  }

  const copy = getTestPushCopy(user.language ?? 'en');
  const delivery = await deliverToSubscriptions(subscriptions, copy, activeSender);

  await recordPushInteraction(userId);

  return {
    ...delivery,
    language: user.language ?? 'en',
    push_configured: isPushConfigured()
  };
}

export async function sendDailyExpenseReminders(
  now = new Date(),
  sender?: PushSender
) {
  const activeSender = resolvePushSender(sender);
  if (activeSender === defaultPushSender && !ensureVapidConfigured()) {
    return {
      skipped: true,
      reason: 'vapid_not_configured',
      sent_users: 0,
      sent_messages: 0,
      skipped_has_expense: 0,
      skipped_paused: 0
    };
  }

  const todayIst = formatIstDateString(now);
  const { utcDateStart, utcDateEnd, istUtcStart, istUtcEnd } = getIstAndUtcDayBounds(todayIst);

  const subscribedUserIds = await PushSubscription.distinct('user_id');
  if (subscribedUserIds.length === 0) {
    return {
      date_ist: todayIst,
      sent_users: 0,
      sent_messages: 0,
      skipped_has_expense: 0,
      skipped_paused: 0
    };
  }

  const candidateUsers = await User.find({
    _id: { $in: subscribedUserIds },
    is_active: true,
    role: { $ne: 'superadmin' },
    push_reminders_enabled: { $ne: false },
    push_last_reminder_date: { $ne: todayIst }
  })
    .select('_id farm_id language push_consecutive_ignored')
    .lean();

  let sentUsers = 0;
  let sentMessages = 0;
  let skippedHasExpense = 0;
  let skippedPaused = 0;

  for (const user of candidateUsers) {
    if (Number(user.push_consecutive_ignored ?? 0) >= MAX_CONSECUTIVE_IGNORED_PUSH_DAYS) {
      skippedPaused += 1;
      continue;
    }

    if (user.farm_id) {
      const recordedExpenseToday = await Expense.exists({
        farm_id: user.farm_id,
        status: { $ne: 'void' },
        $or: [{ created_by: user._id }, { paid_by_user_id: user._id }],
        $and: [
          {
            $or: [
              { expense_date: { $gte: utcDateStart, $lt: utcDateEnd } },
              { created_at: { $gte: istUtcStart, $lt: istUtcEnd } }
            ]
          }
        ]
      });

      if (recordedExpenseToday) {
        await recordPushInteraction(user._id.toString());
        skippedHasExpense += 1;
        continue;
      }
    }

    // Atomic per-user daily claim ensures at most one daily reminder push per user per IST day.
    const claimed = await User.findOneAndUpdate(
      {
        _id: user._id,
        is_active: true,
        push_reminders_enabled: { $ne: false },
        push_consecutive_ignored: { $lt: MAX_CONSECUTIVE_IGNORED_PUSH_DAYS },
        push_last_reminder_date: { $ne: todayIst }
      },
      {
        $set: { push_last_reminder_date: todayIst },
        $inc: { push_consecutive_ignored: 1 }
      },
      { new: true }
    ).lean();

    if (!claimed) {
      continue;
    }

    const subscriptions = await PushSubscription.find({ user_id: user._id }).lean();
    if (subscriptions.length === 0) {
      continue;
    }

    const copy = getDailyReminderCopy(claimed.language ?? 'mr', todayIst);
    const result = await deliverToSubscriptions(subscriptions, copy, activeSender);
    if (result.sent > 0) {
      sentUsers += 1;
      sentMessages += result.sent;
    }
  }

  return {
    date_ist: todayIst,
    sent_users: sentUsers,
    sent_messages: sentMessages,
    skipped_has_expense: skippedHasExpense,
    skipped_paused: skippedPaused
  };
}

import axios from 'axios';
import mongoose from 'mongoose';
import { APP_NAME } from '../config/brand.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import Expense from '../db/models/Expense.js';
import Farm from '../db/models/Farm.js';
import Notification from '../db/models/Notification.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { AppError } from '../utils/errors.js';
import { formatLocaleMoney, toLocaleDigits } from '../utils/localeFormat.js';
import { recordAudit } from './auditService.js';
import { sendPushAlertToUser } from './push.service.js';

export interface NotificationPreferencesShape {
  channels: {
    in_app: boolean;
    push: boolean;
    whatsapp_share: boolean;
  };
  events: {
    partner_requests: boolean;
    settlements: boolean;
    daily_reminder: boolean;
    overdue_receivables: boolean;
    mandi_alerts: boolean;
  };
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesShape = {
  channels: {
    in_app: true,
    push: true,
    whatsapp_share: true
  },
  events: {
    partner_requests: true,
    settlements: true,
    daily_reminder: true,
    overdue_receivables: true,
    mandi_alerts: true
  }
};

function resolveNotificationEventBucket(
  type: string
): keyof NotificationPreferencesShape['events'] | null {
  if (type.includes('request') || type.includes('approval') || type.includes('expense_pending')) {
    return 'partner_requests';
  }
  if (type.includes('settlement') || type.includes('ledger')) {
    return 'settlements';
  }
  if (type.includes('daily') || type.includes('reminder')) {
    return 'daily_reminder';
  }
  if (type.includes('overdue') || type.includes('receivable')) {
    return 'overdue_receivables';
  }
  if (type.includes('mandi') || type.includes('price')) {
    return 'mandi_alerts';
  }
  return null;
}

function normalizeUserNotificationPrefs(
  raw: {
    channels?: Partial<NotificationPreferencesShape['channels']> | null;
    events?: Partial<NotificationPreferencesShape['events']> | null;
  } | null | undefined,
  legacyPushEnabled = true
): NotificationPreferencesShape {
  return {
    channels: {
      in_app: raw?.channels?.in_app ?? DEFAULT_NOTIFICATION_PREFERENCES.channels.in_app,
      push: raw?.channels?.push ?? Boolean(legacyPushEnabled),
      whatsapp_share:
        raw?.channels?.whatsapp_share ?? DEFAULT_NOTIFICATION_PREFERENCES.channels.whatsapp_share
    },
    events: {
      partner_requests:
        raw?.events?.partner_requests ?? DEFAULT_NOTIFICATION_PREFERENCES.events.partner_requests,
      settlements: raw?.events?.settlements ?? DEFAULT_NOTIFICATION_PREFERENCES.events.settlements,
      daily_reminder:
        raw?.events?.daily_reminder ?? DEFAULT_NOTIFICATION_PREFERENCES.events.daily_reminder,
      overdue_receivables:
        raw?.events?.overdue_receivables ??
        DEFAULT_NOTIFICATION_PREFERENCES.events.overdue_receivables,
      mandi_alerts: raw?.events?.mandi_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.events.mandi_alerts
    }
  };
}

export type WhatsAppTemplateName = 'settlement_ready' | 'wage_paid' | 'monthly_summary';

export interface WhatsAppTemplatePayload {
  toPhone: string;
  type: string;
  template: WhatsAppTemplateName | string;
  title: string;
  body: string;
  link?: string;
}

export interface WhatsAppProvider {
  readonly name: string;
  sendTemplate(payload: WhatsAppTemplatePayload): Promise<{ queued: boolean; messageId?: string }>;
}

export function normalizeIndianWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function resolveWhatsAppTemplate(notificationType: string): WhatsAppTemplateName | null {
  switch (notificationType) {
    case 'settlement_ready':
      return 'settlement_ready';
    case 'wage_paid':
    case 'wage_payment_recorded':
      return 'wage_paid';
    case 'monthly_summary':
      return 'monthly_summary';
    default:
      return null;
  }
}

export class NoOpWhatsAppProvider implements WhatsAppProvider {
  public readonly name = 'noop';

  async sendTemplate(
    _payload: WhatsAppTemplatePayload
  ): Promise<{ queued: boolean; messageId?: string }> {
    return { queued: false };
  }
}

export class GupshupWhatsAppProvider implements WhatsAppProvider {
  public readonly name = 'gupshup';

  constructor(
    private readonly apiKey: string,
    private readonly source: string = APP_NAME
  ) {}

  async sendTemplate(
    payload: WhatsAppTemplatePayload
  ): Promise<{ queued: boolean; messageId?: string }> {
    const dest = normalizeIndianWhatsAppPhone(payload.toPhone);
    const body = new URLSearchParams({
      channel: 'whatsapp',
      source: this.source,
      destination: dest,
      'src.name': this.source,
      template: JSON.stringify({
        id: payload.template,
        params: [payload.title, payload.body]
      })
    });

    const response = await axios.post<{ messageId?: string; status?: string }>(
      'https://api.gupshup.io/wa/api/v1/template/msg',
      body.toString(),
      {
        headers: {
          apikey: this.apiKey,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        timeout: 15000
      }
    );

    return {
      queued: true,
      messageId: response.data?.messageId ?? ''
    };
  }
}

export class Msg91WhatsAppProvider implements WhatsAppProvider {
  public readonly name = 'msg91';

  constructor(
    private readonly apiKey: string,
    private readonly integratedNumber: string = '',
    private readonly namespace: string = ''
  ) {}

  async sendTemplate(
    payload: WhatsAppTemplatePayload
  ): Promise<{ queued: boolean; messageId?: string }> {
    const dest = normalizeIndianWhatsAppPhone(payload.toPhone);
    const response = await axios.post<{
      data?: { message_id?: string };
      request_id?: string;
      message_id?: string;
    }>(
      'https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/',
      {
        integrated_number: this.integratedNumber,
        content_type: 'template',
        payload: {
          to: dest,
          type: 'template',
          template: {
            name: payload.template,
            ...(this.namespace ? { namespace: this.namespace } : {}),
            language: { code: 'en', policy: 'deterministic' },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: payload.title },
                  { type: 'text', text: payload.body }
                ]
              }
            ]
          }
        }
      },
      {
        headers: {
          authkey: this.apiKey,
          'Content-Type': 'application/json'
        },
        timeout: 15000
      }
    );

    return {
      queued: true,
      messageId:
        response.data?.data?.message_id ??
        response.data?.message_id ??
        response.data?.request_id ??
        ''
    };
  }
}

export function createWhatsAppProviderFromEnv(): WhatsAppProvider {
  const providerName = (process.env.WHATSAPP_PROVIDER ?? env.WHATSAPP_PROVIDER).trim().toLowerCase();
  const apiKey = (process.env.WHATSAPP_API_KEY ?? env.WHATSAPP_API_KEY).trim();
  const sender = (process.env.WHATSAPP_SENDER ?? env.WHATSAPP_SENDER).trim() || APP_NAME;
  const namespace = (
    process.env.WHATSAPP_TEMPLATE_NAMESPACE ?? env.WHATSAPP_TEMPLATE_NAMESPACE
  ).trim();

  if (!apiKey || providerName === 'noop') {
    return new NoOpWhatsAppProvider();
  }
  if (providerName === 'gupshup') {
    return new GupshupWhatsAppProvider(apiKey, sender);
  }
  if (providerName === 'msg91') {
    return new Msg91WhatsAppProvider(apiKey, sender, namespace);
  }
  return new NoOpWhatsAppProvider();
}

let customProviderOverride: WhatsAppProvider | null = null;
let retryBaseDelayMs = 300;
let queueChain: Promise<void> = Promise.resolve();
const pendingQueueTasks = new Set<Promise<void>>();

export function setWhatsAppProvider(provider: WhatsAppProvider): void {
  customProviderOverride = provider;
}

export function resetWhatsAppProvider(): void {
  customProviderOverride = null;
}

export function getWhatsAppProvider(): WhatsAppProvider {
  return customProviderOverride ?? createWhatsAppProviderFromEnv();
}

export function setWhatsAppRetryBaseMs(ms: number): void {
  retryBaseDelayMs = Math.max(0, Math.floor(ms));
}

export async function waitForWhatsAppQueue(): Promise<void> {
  await queueChain;
  await Promise.allSettled(Array.from(pendingQueueTasks));
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function dispatchWhatsAppWithRetries(params: {
  notificationId: string;
  userId: string;
  farmId: string | null;
  provider: WhatsAppProvider;
  payload: WhatsAppTemplatePayload;
}): Promise<void> {
  const maxAttempts = 3; // initial try + 2 retries
  let lastError = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await params.provider.sendTemplate(params.payload);
      if (mongoose.connection.readyState === 1) {
        await Notification.updateOne(
          { _id: params.notificationId },
          {
            $set: {
              whatsapp_provider: params.provider.name,
              whatsapp_template: params.payload.template,
              whatsapp_status: res.queued ? 'sent' : 'skipped',
              whatsapp_message_id: res.messageId ?? '',
              whatsapp_attempts: attempt,
              whatsapp_error: ''
            }
          }
        );
      }
      logger.info(
        {
          notification_id: params.notificationId,
          provider: params.provider.name,
          template: params.payload.template,
          attempt,
          message_id: res.messageId ?? null
        },
        res.queued ? 'WhatsApp template dispatched' : 'WhatsApp dispatch skipped by provider'
      );
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      logger.warn(
        {
          notification_id: params.notificationId,
          provider: params.provider.name,
          template: params.payload.template,
          attempt,
          max_attempts: maxAttempts,
          err: lastError
        },
        'WhatsApp template send failed'
      );
      if (attempt < maxAttempts) {
        await sleep(retryBaseDelayMs * attempt);
      }
    }
  }

  if (mongoose.connection.readyState === 1) {
    await Notification.updateOne(
      { _id: params.notificationId },
      {
        $set: {
          whatsapp_provider: params.provider.name,
          whatsapp_template: params.payload.template,
          whatsapp_status: 'failed',
          whatsapp_attempts: maxAttempts,
          whatsapp_error: lastError
        }
      }
    );
    await recordAudit({
      farmId: params.farmId,
      userId: params.userId,
      action: 'NOTIFICATION_DISPATCH_FAILED',
      entity: 'notifications',
      entityId: params.notificationId,
      after: {
        type: params.payload.type,
        template: params.payload.template,
        provider: params.provider.name,
        attempts: maxAttempts,
        error: lastError
      },
      source: 'system'
    });
  }
}

export interface NotifyInput {
  type: string;
  title: string;
  body?: string;
  link?: string;
  farmId?: string | null;
}

export async function notify(userId: string, input: NotifyInput) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Valid userId is required for notification');
  }

  const user = await User.findById(userId)
    .select('farm_id phone notification_preferences push_reminders_enabled')
    .lean();
  const prefs = normalizeUserNotificationPrefs(
    user?.notification_preferences,
    user?.push_reminders_enabled ?? true
  );
  const eventBucket = resolveNotificationEventBucket(input.type);
  const eventAllowed = eventBucket ? prefs.events[eventBucket] : true;

  const resolvedFarmId = input.farmId ?? (user?.farm_id ? user.farm_id.toString() : null);
  const provider = getWhatsAppProvider();
  const templateName = resolveWhatsAppTemplate(input.type);
  const hasPhone = Boolean(user?.phone?.trim());
  const shouldDispatch =
    eventAllowed &&
    prefs.channels.whatsapp_share &&
    hasPhone &&
    provider.name !== 'noop' &&
    (templateName !== null || customProviderOverride !== null);

  if (!eventAllowed || !prefs.channels.in_app) {
    return {
      id: '',
      user_id: userId,
      farm_id: resolvedFarmId,
      type: input.type,
      title: input.title,
      body: input.body ?? '',
      link: input.link ?? '',
      read_at: null,
      skipped_by_preferences: true
    };
  }

  const doc = await Notification.create({
    user_id: userId,
    farm_id: resolvedFarmId,
    type: input.type,
    title: input.title,
    body: input.body ?? '',
    link: input.link ?? '',
    read_at: null,
    whatsapp_provider: provider.name,
    whatsapp_template: templateName ?? input.type,
    whatsapp_status: shouldDispatch ? 'pending' : 'skipped',
    whatsapp_message_id: '',
    whatsapp_attempts: 0,
    whatsapp_error: ''
  });

  if (!shouldDispatch) {
    logger.info(
      {
        notification_id: doc._id.toString(),
        userId,
        type: input.type,
        template: templateName ?? input.type,
        provider: provider.name,
        reason: !hasPhone ? 'missing_phone' : 'no_provider_key'
      },
      'WhatsApp notification logged and skipped'
    );
  } else if (user?.phone) {
    const taskPromise = (async () => {
      await dispatchWhatsAppWithRetries({
        notificationId: doc._id.toString(),
        userId,
        farmId: resolvedFarmId,
        provider,
        payload: {
          toPhone: user.phone,
          type: input.type,
          template: templateName ?? input.type,
          title: input.title,
          body: input.body ?? '',
          link: input.link
        }
      });
    })();
    pendingQueueTasks.add(taskPromise);
    queueChain = queueChain
      .then(() => taskPromise)
      .catch(async (err) => {
        logger.warn(
          {
            err,
            notification_id: doc._id.toString(),
            userId,
            farmId: resolvedFarmId,
            type: input.type
          },
          'Async WhatsApp notification queue dispatch failed'
        );
        await recordAudit({
          farmId: resolvedFarmId,
          userId,
          action: 'NOTIFICATION_DISPATCH_FAILED',
          entity: 'notifications',
          entityId: doc._id.toString(),
          after: {
            type: input.type,
            template: templateName ?? input.type,
            error: err instanceof Error ? err.message : String(err)
          },
          source: 'system'
        });
      })
      .finally(() => {
        pendingQueueTasks.delete(taskPromise);
      });
  }

  return {
    ...doc.toObject(),
    id: doc._id.toString(),
    user_id: doc.user_id.toString(),
    farm_id: doc.farm_id ? doc.farm_id.toString() : null
  };
}

export async function sendMonthlyOwnerSummaries(monthYm?: string): Promise<{
  month: string;
  farms_notified: number;
  summaries: Array<{
    farm_id: string;
    farm_name: string;
    report_link: string;
    whatsapp_share_url: string;
    push_sent: number;
  }>;
}> {
  const now = new Date();
  const targetYm =
    monthYm && /^\d{4}-\d{2}$/.test(monthYm)
      ? monthYm
      : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const [yStr, mStr] = targetYm.split('-');
  const start = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(Number(yStr), Number(mStr), 1, 0, 0, 0, 0));

  const farms = await Farm.find({ is_active: true, owner_user_id: { $ne: null } })
    .select('_id name owner_user_id language')
    .lean();

  const baseAppUrl = (env.allowedOrigins[0] || '').replace(/\/+$/, '');
  const summaries: Array<{
    farm_id: string;
    farm_name: string;
    report_link: string;
    whatsapp_share_url: string;
    push_sent: number;
  }> = [];

  for (const farm of farms) {
    if (!farm.owner_user_id) continue;
    const ownerId = farm.owner_user_id.toString();
    const ownerDoc = await User.findById(ownerId).select('language use_english_numerals').lean();
    const lang = (ownerDoc?.language ?? farm.language ?? 'en') as 'en' | 'mr' | 'hi';
    const englishNumerals = ownerDoc?.use_english_numerals ?? false;

    const [expAgg, saleAgg] = await Promise.all([
      Expense.aggregate<{ total: number }>([
        {
          $match: {
            farm_id: farm._id,
            status: { $ne: 'void' },
            expense_date: { $gte: start, $lt: end }
          }
        },
        { $group: { _id: null, total: { $sum: '$amount_paise' } } }
      ]),
      Sale.aggregate<{ total: number }>([
        {
          $match: {
            farm_id: farm._id,
            status: { $ne: 'void' },
            sale_date: { $gte: start, $lt: end }
          }
        },
        { $group: { _id: null, total: { $sum: '$net_paise' } } }
      ])
    ]);

    const expPaise = expAgg[0]?.total ?? 0;
    const revPaise = saleAgg[0]?.total ?? 0;
    const netPaise = revPaise - expPaise;
    const expStr = formatLocaleMoney(expPaise, lang, englishNumerals);
    const revStr = formatLocaleMoney(revPaise, lang, englishNumerals);
    const netStr = formatLocaleMoney(netPaise, lang, englishNumerals);
    const ymStr = toLocaleDigits(targetYm, lang, englishNumerals);

    const reportPath = `/reports?month=${encodeURIComponent(targetYm)}&year=${yStr}&mode=monthly`;
    const fullReportUrl = baseAppUrl ? `${baseAppUrl}${reportPath}` : reportPath;
    const title =
      lang === 'mr'
        ? `${farm.name}: ${ymStr} मासिक सारांश`
        : lang === 'hi'
          ? `${farm.name}: ${ymStr} मासिक सारांश`
          : `${farm.name} monthly summary (${targetYm})`;
    const body =
      lang === 'mr'
        ? `${ymStr} खर्च: ${expStr}, उत्पन्न: ${revStr}, निव्वळ: ${netStr}. अहवाल उघडा: ${fullReportUrl}`
        : lang === 'hi'
          ? `${ymStr} खर्च: ${expStr}, आय: ${revStr}, शुद्ध: ${netStr}. रिपोर्ट खोलें: ${fullReportUrl}`
          : `${targetYm} Expenses: ${expStr}, Revenue: ${revStr}, Net: ${netStr}. Open report: ${fullReportUrl}`;
    const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(`${title}\n${body}`)}`;

    await notify(ownerId, {
      farmId: farm._id.toString(),
      type: 'monthly_summary',
      title,
      body,
      link: reportPath
    });

    const pushResult = await sendPushAlertToUser(ownerId, {
      title,
      body,
      url: reportPath,
      tag: `monthly-summary-${targetYm}`
    });

    summaries.push({
      farm_id: farm._id.toString(),
      farm_name: farm.name,
      report_link: reportPath,
      whatsapp_share_url: whatsappShareUrl,
      push_sent: pushResult.sent
    });
  }

  return { month: targetYm, farms_notified: summaries.length, summaries };
}

export async function listUserNotifications(
  userId: string,
  options: { page?: number; limit?: number; unreadOnly?: boolean } = {}
) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(200, Math.max(1, options.limit ?? 30));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { user_id: userId };
  if (options.unreadOnly) {
    filter.read_at = null;
  }

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ created_at: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user_id: userId, read_at: null })
  ]);

  return {
    items: items.map((n) => ({
      ...n,
      id: n._id.toString(),
      user_id: n.user_id.toString(),
      farm_id: n.farm_id ? n.farm_id.toString() : null
    })),
    total,
    page,
    limit,
    unread_count: unreadCount
  };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) {
    throw new AppError(404, 'NOT_FOUND', 'Notification not found');
  }

  const updated = await Notification.findOneAndUpdate(
    { _id: notificationId, user_id: userId },
    { $set: { read_at: new Date() } },
    { new: true }
  ).lean();

  if (!updated) {
    throw new AppError(404, 'NOT_FOUND', 'Notification not found');
  }

  const unreadCount = await Notification.countDocuments({ user_id: userId, read_at: null });
  return {
    notification: {
      ...updated,
      id: updated._id.toString(),
      user_id: updated.user_id.toString(),
      farm_id: updated.farm_id ? updated.farm_id.toString() : null
    },
    unread_count: unreadCount
  };
}

export async function markAllNotificationsRead(userId: string) {
  const result = await Notification.updateMany(
    { user_id: userId, read_at: null },
    { $set: { read_at: new Date() } }
  );
  return {
    marked_count: result.modifiedCount ?? 0,
    unread_count: 0
  };
}

export async function getUserNotificationPreferences(
  userId: string
): Promise<NotificationPreferencesShape> {
  const user = await User.findById(userId)
    .select('notification_preferences push_reminders_enabled')
    .lean();
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }
  return normalizeUserNotificationPrefs(
    user.notification_preferences,
    user.push_reminders_enabled ?? true
  );
}

export async function updateUserNotificationPreferences(
  userId: string,
  patch: {
    channels?: Partial<NotificationPreferencesShape['channels']>;
    events?: Partial<NotificationPreferencesShape['events']>;
  },
  meta: { farmId?: string | null; role?: string; ip?: string; userAgent?: string } = {}
): Promise<NotificationPreferencesShape> {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const current = normalizeUserNotificationPrefs(
    user.notification_preferences,
    user.push_reminders_enabled ?? true
  );
  const next: NotificationPreferencesShape = {
    channels: {
      in_app: patch.channels?.in_app ?? current.channels.in_app,
      push: patch.channels?.push ?? current.channels.push,
      whatsapp_share: patch.channels?.whatsapp_share ?? current.channels.whatsapp_share
    },
    events: {
      partner_requests: patch.events?.partner_requests ?? current.events.partner_requests,
      settlements: patch.events?.settlements ?? current.events.settlements,
      daily_reminder: patch.events?.daily_reminder ?? current.events.daily_reminder,
      overdue_receivables: patch.events?.overdue_receivables ?? current.events.overdue_receivables,
      mandi_alerts: patch.events?.mandi_alerts ?? current.events.mandi_alerts
    }
  };

  user.notification_preferences = next;
  user.push_reminders_enabled = next.channels.push && next.events.daily_reminder;
  await user.save();

  await recordAudit({
    farmId: meta.farmId ?? (user.farm_id ? user.farm_id.toString() : null),
    userId,
    action: 'UPDATE_NOTIFICATION_PREFERENCES',
    entity: 'users',
    entityId: userId,
    before: current,
    after: next,
    source: meta.role ?? '',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return next;
}

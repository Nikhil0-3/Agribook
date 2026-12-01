import mongoose from 'mongoose';
import { logger } from '../config/logger.js';
import Notification from '../db/models/Notification.js';
import User from '../db/models/User.js';
import { AppError } from '../utils/errors.js';

export interface WhatsAppTemplatePayload {
  toPhone: string;
  type: string;
  title: string;
  body: string;
  link?: string;
}

export interface WhatsAppProvider {
  readonly name: string;
  sendTemplate(payload: WhatsAppTemplatePayload): Promise<{ queued: boolean; messageId?: string }>;
}

export class NoOpWhatsAppProvider implements WhatsAppProvider {
  public readonly name = 'noop';

  async sendTemplate(
    _payload: WhatsAppTemplatePayload
  ): Promise<{ queued: boolean; messageId?: string }> {
    return { queued: false };
  }
}

let activeWhatsAppProvider: WhatsAppProvider = new NoOpWhatsAppProvider();

export function setWhatsAppProvider(provider: WhatsAppProvider): void {
  activeWhatsAppProvider = provider;
}

export function getWhatsAppProvider(): WhatsAppProvider {
  return activeWhatsAppProvider;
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

  const user = await User.findById(userId).select('farm_id phone').lean();
  const resolvedFarmId = input.farmId ?? (user?.farm_id ? user.farm_id.toString() : null);

  const doc = await Notification.create({
    user_id: userId,
    farm_id: resolvedFarmId,
    type: input.type,
    title: input.title,
    body: input.body ?? '',
    link: input.link ?? '',
    read_at: null
  });

  if (user?.phone) {
    try {
      await activeWhatsAppProvider.sendTemplate({
        toPhone: user.phone,
        type: input.type,
        title: input.title,
        body: input.body ?? '',
        link: input.link
      });
    } catch (err) {
      logger.warn(
        { userId, type: input.type, err: err instanceof Error ? err.message : String(err) },
        'WhatsApp notification dispatch failed; in-app notification preserved'
      );
    }
  }

  return {
    ...doc.toObject(),
    id: doc._id.toString(),
    user_id: doc.user_id.toString(),
    farm_id: doc.farm_id ? doc.farm_id.toString() : null
  };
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

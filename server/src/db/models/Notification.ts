import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const notificationSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null, index: true },
    type: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, default: '' },
    link: { type: String, default: '' },
    read_at: { type: Date, default: null },
    whatsapp_provider: { type: String, default: '' },
    whatsapp_template: { type: String, default: '' },
    whatsapp_status: {
      type: String,
      enum: ['', 'pending', 'sent', 'skipped', 'failed'],
      default: ''
    },
    whatsapp_message_id: { type: String, default: '' },
    whatsapp_attempts: { type: Number, default: 0, min: 0 },
    whatsapp_error: { type: String, default: '' }
  },
  {
    collection: 'notifications',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

notificationSchema.index({ user_id: 1, read_at: 1, created_at: -1 });
// Automatically expire notifications after 90 days
notificationSchema.index({ created_at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export type NotificationDoc = InferSchemaType<typeof notificationSchema>;

const Notification: Model<NotificationDoc> =
  (mongoose.models.Notification as Model<NotificationDoc> | undefined) ??
  mongoose.model<NotificationDoc>('Notification', notificationSchema);
export default Notification;

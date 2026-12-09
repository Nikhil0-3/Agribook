import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const pushKeysSchema = new Schema(
  {
    p256dh: { type: String, required: true, trim: true },
    auth: { type: String, required: true, trim: true }
  },
  { _id: false }
);

const pushSubscriptionSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null, index: true },
    endpoint: { type: String, required: true, trim: true },
    keys: { type: pushKeysSchema, required: true },
    user_agent: { type: String, default: '', trim: true }
  },
  {
    collection: 'push_subscriptions',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

pushSubscriptionSchema.index({ user_id: 1, created_at: -1 });
pushSubscriptionSchema.index({ endpoint: 1 }, { unique: true });

export type PushSubscriptionDoc = InferSchemaType<typeof pushSubscriptionSchema>;

const PushSubscription: Model<PushSubscriptionDoc> =
  (mongoose.models.PushSubscription as Model<PushSubscriptionDoc> | undefined) ??
  mongoose.model<PushSubscriptionDoc>('PushSubscription', pushSubscriptionSchema);
export default PushSubscription;

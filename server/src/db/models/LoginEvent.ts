import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const loginEventSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null },
    method: {
      type: String,
      enum: ['pin', 'password', 'webauthn', 'otp', 'invite'],
      required: true
    },
    device_label: { type: String, default: '', trim: true },
    user_agent: { type: String, default: '', trim: true },
    ip: { type: String, default: '', trim: true }
  },
  {
    collection: 'login_events',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

loginEventSchema.index({ user_id: 1, created_at: -1 });
loginEventSchema.index({ created_at: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export type LoginEventDoc = InferSchemaType<typeof loginEventSchema>;

const LoginEvent: Model<LoginEventDoc> =
  (mongoose.models.LoginEvent as Model<LoginEventDoc> | undefined) ??
  mongoose.model<LoginEventDoc>('LoginEvent', loginEventSchema);
export default LoginEvent;

import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const authSessionSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null },
    token_hash: { type: String, required: true },
    device_label: { type: String, default: '', trim: true },
    user_agent: { type: String, default: '', trim: true },
    ip: { type: String, default: '', trim: true },
    remember_me: { type: Boolean, default: true },
    last_active_at: { type: Date, required: true, default: Date.now },
    expires_at: { type: Date, required: true },
    revoked_at: { type: Date, default: null }
  },
  {
    collection: 'auth_sessions',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

authSessionSchema.index({ user_id: 1, revoked_at: 1, last_active_at: -1 });
authSessionSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

export type AuthSessionDoc = InferSchemaType<typeof authSessionSchema>;

const AuthSession: Model<AuthSessionDoc> =
  (mongoose.models.AuthSession as Model<AuthSessionDoc> | undefined) ??
  mongoose.model<AuthSessionDoc>('AuthSession', authSessionSchema);
export default AuthSession;

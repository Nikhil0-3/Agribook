import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const webAuthnCredentialSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null },
    credential_id: { type: String, required: true, trim: true },
    public_key: { type: String, required: true },
    counter: { type: Number, required: true, default: 0, min: 0 },
    transports: { type: [String], default: [] },
    device_label: { type: String, default: '', trim: true },
    user_agent: { type: String, default: '', trim: true },
    last_used_at: { type: Date, default: null }
  },
  {
    collection: 'webauthn_credentials',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

webAuthnCredentialSchema.index({ credential_id: 1 }, { unique: true });

export type WebAuthnCredentialDoc = InferSchemaType<typeof webAuthnCredentialSchema>;

const WebAuthnCredential: Model<WebAuthnCredentialDoc> =
  (mongoose.models.WebAuthnCredential as Model<WebAuthnCredentialDoc> | undefined) ??
  mongoose.model<WebAuthnCredentialDoc>('WebAuthnCredential', webAuthnCredentialSchema);
export default WebAuthnCredential;

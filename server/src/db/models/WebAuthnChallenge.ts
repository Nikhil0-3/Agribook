import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const webAuthnChallengeSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    challenge: { type: String, required: true },
    type: {
      type: String,
      enum: ['registration', 'authentication', 'settlement_confirm'],
      required: true
    },
    expires_at: { type: Date, required: true }
  },
  {
    collection: 'webauthn_challenges',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

webAuthnChallengeSchema.index({ challenge: 1 }, { unique: true });
webAuthnChallengeSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

export type WebAuthnChallengeDoc = InferSchemaType<typeof webAuthnChallengeSchema>;

const WebAuthnChallenge: Model<WebAuthnChallengeDoc> =
  (mongoose.models.WebAuthnChallenge as Model<WebAuthnChallengeDoc> | undefined) ??
  mongoose.model<WebAuthnChallengeDoc>('WebAuthnChallenge', webAuthnChallengeSchema);
export default WebAuthnChallenge;

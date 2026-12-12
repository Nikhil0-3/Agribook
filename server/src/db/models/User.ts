import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const userSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: ['superadmin', 'owner', 'partner', 'worker', 'manager'],
      required: true
    },
    pin_hash: { type: String, default: '' },
    password_hash: { type: String, default: '' },
    refresh_token_hash: { type: String, default: '' },
    invite_code_hash: { type: String, default: '' },
    invite_expires_at: { type: Date, default: null },
    invite_used_at: { type: Date, default: null },
    birth_year: { type: Number, default: null },
    otp_hash: { type: String, default: '' },
    otp_expires_at: { type: Date, default: null },
    otp_sent_count: { type: Number, default: 0 },
    otp_window_start: { type: Date, default: null },
    language: { type: String, enum: ['mr', 'hi', 'en'], default: 'en' },
    use_english_numerals: { type: Boolean, default: false },
    village: { type: String, default: '', trim: true },
    wage_type: { type: String, enum: ['daily', 'hourly', 'piece'], default: 'daily' },
    daily_rate_paise: { type: Number, default: 0, min: 0 },
    hourly_rate_paise: { type: Number, default: 0, min: 0 },
    piece_rate_paise: { type: Number, default: 0, min: 0 },
    joining_date: { type: Date, default: null },
    is_active: { type: Boolean, default: true },
    must_change_pin: { type: Boolean, default: false },
    push_reminders_enabled: { type: Boolean, default: true },
    push_consecutive_ignored: { type: Number, default: 0, min: 0 },
    push_last_reminder_date: { type: String, default: '' },
    push_last_interaction_at: { type: Date, default: null },
    notification_preferences: {
      channels: {
        in_app: { type: Boolean, default: true },
        push: { type: Boolean, default: true },
        whatsapp_share: { type: Boolean, default: true }
      },
      events: {
        partner_requests: { type: Boolean, default: true },
        settlements: { type: Boolean, default: true },
        daily_reminder: { type: Boolean, default: true },
        overdue_receivables: { type: Boolean, default: true },
        mandi_alerts: { type: Boolean, default: true }
      }
    },
    last_login_at: { type: Date, default: null },
    deleted_at: { type: Date, default: null },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  {
    collection: 'users',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

userSchema.index({ farm_id: 1, phone: 1 }, { unique: true });

export type UserDoc = InferSchemaType<typeof userSchema>;

const User: Model<UserDoc> =
  (mongoose.models.User as Model<UserDoc> | undefined) ??
  mongoose.model<UserDoc>('User', userSchema);
export default User;

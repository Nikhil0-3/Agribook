import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const partnershipSettlementEntrySchema = new Schema(
  {
    amount_paise: { type: Number, required: true, min: 0 },
    mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
    settled_at: { type: Date, required: true },
    note: { type: String, default: '' },
    recorded_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    balance_before_paise: { type: Number, required: true },
    balance_after_paise: { type: Number, required: true },
    settlement_status: {
      type: String,
      enum: ['pending', 'attested', 'disputed'],
      default: 'pending'
    },
    owner_attested_at: { type: Date, default: null },
    owner_attested_method: { type: String, enum: ['', 'session', 'webauthn', 'otp'], default: 'session' },
    partner_attested_at: { type: Date, default: null },
    partner_attested_method: { type: String, enum: ['', 'session', 'webauthn', 'otp'], default: '' }
  },
  { _id: true }
);

const partnershipSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    partner_user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    partner_name: { type: String, required: true, trim: true },
    revenue_share_pct: { type: Number, required: true, min: 0, max: 100 },
    start_date: { type: Date, required: true, default: Date.now },
    end_date: { type: Date, default: null },
    status: { type: String, enum: ['draft', 'active', 'closed'], default: 'active' },
    approval_required: { type: Boolean, default: true },
    settled_at: { type: Date, default: null },
    settled_paise: { type: Number, default: 0 },
    settlement_note: { type: String, default: '' },
    balance_paise: { type: Number, default: 0 },
    settlement_status: {
      type: String,
      enum: ['', 'pending', 'attested', 'disputed'],
      default: ''
    },
    settlement_proposed_at: { type: Date, default: null },
    settlement_dispute_deadline_at: { type: Date, default: null },
    settlement_expired_notified_at: { type: Date, default: null },
    settlement_dispute_reason: { type: String, default: '' },
    settlement_disputed_at: { type: Date, default: null },
    settlement_disputed_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    owner_attested_at: { type: Date, default: null },
    owner_attested_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    owner_attested_method: { type: String, enum: ['', 'session', 'webauthn', 'otp'], default: '' },
    partner_attested_at: { type: Date, default: null },
    partner_attested_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    partner_attested_method: { type: String, enum: ['', 'session', 'webauthn', 'otp'], default: '' },
    opening_balance_set: { type: Boolean, default: false },
    opening_balance_paise: { type: Number, default: 0 },
    opening_balance_note: { type: String, default: '' },
    opening_balance_date: { type: Date, default: null },
    settlements: { type: [partnershipSettlementEntrySchema], default: [] }
  },
  {
    collection: 'partnerships',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

partnershipSchema.index({ cycle_id: 1, partner_user_id: 1 }, { unique: true });
partnershipSchema.index({ farm_id: 1, status: 1 });
partnershipSchema.index({ farm_id: 1, cycle_id: 1 });
partnershipSchema.index({ farm_id: 1, partner_user_id: 1 });

export type PartnershipDoc = InferSchemaType<typeof partnershipSchema>;

const Partnership: Model<PartnershipDoc> =
  (mongoose.models.Partnership as Model<PartnershipDoc> | undefined) ??
  mongoose.model<PartnershipDoc>('Partnership', partnershipSchema);
export default Partnership;

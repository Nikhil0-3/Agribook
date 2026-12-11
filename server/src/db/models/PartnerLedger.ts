import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const partnerLedgerSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    partnership_id: {
      type: Schema.Types.ObjectId,
      ref: 'Partnership',
      required: true,
      index: true
    },
    entry_date: { type: Date, required: true, default: Date.now },
    type: {
      type: String,
      enum: [
        'expense_paid',
        'expense_share',
        'revenue_share',
        'revenue_received',
        'cash_advance',
        'cash_received',
        'capital_in',
        'opening_balance',
        'settlement',
        'adjustment'
      ],
      required: true
    },
    ref_type: { type: String, default: '', trim: true },
    ref_id: { type: Schema.Types.ObjectId, default: null },
    debit_paise: { type: Number, default: 0, min: 0 },
    credit_paise: { type: Number, default: 0, min: 0 },
    narration: { type: String, default: '' },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    is_reversal: { type: Boolean, default: false },
    reversal_of: { type: Schema.Types.ObjectId, ref: 'PartnerLedger', default: null },
    status: { type: String, enum: ['draft', 'posted', 'void'], default: 'posted' },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null },
    prev_hash: { type: String, default: '' },
    record_hash: { type: String, default: '' }
  },
  {
    collection: 'partner_ledger',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

partnerLedgerSchema.index({ partnership_id: 1, created_at: 1, _id: 1 });
partnerLedgerSchema.index({
  farm_id: 1,
  partnership_id: 1,
  status: 1,
  entry_date: 1,
  created_at: 1,
  _id: 1
});
partnerLedgerSchema.index({ record_hash: 1 }, { sparse: true });

export type PartnerLedgerDoc = InferSchemaType<typeof partnerLedgerSchema>;

const PartnerLedger: Model<PartnerLedgerDoc> =
  (mongoose.models.PartnerLedger as Model<PartnerLedgerDoc> | undefined) ??
  mongoose.model<PartnerLedgerDoc>('PartnerLedger', partnerLedgerSchema);
export default PartnerLedger;

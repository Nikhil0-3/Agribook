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
    status: { type: String, enum: ['draft', 'posted', 'void'], default: 'posted' },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null }
  },
  {
    collection: 'partner_ledger',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

export type PartnerLedgerDoc = InferSchemaType<typeof partnerLedgerSchema>;

const PartnerLedger: Model<PartnerLedgerDoc> =
  (mongoose.models.PartnerLedger as Model<PartnerLedgerDoc> | undefined) ??
  mongoose.model<PartnerLedgerDoc>('PartnerLedger', partnerLedgerSchema);
export default PartnerLedger;

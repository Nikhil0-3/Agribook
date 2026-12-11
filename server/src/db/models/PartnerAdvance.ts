import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const partnerAdvanceSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    partnership_id: {
      type: Schema.Types.ObjectId,
      ref: 'Partnership',
      required: true,
      index: true
    },
    partner_user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    kind: { type: String, enum: ['advance', 'repayment'], default: 'advance' },
    amount_paise: { type: Number, required: true },
    advance_date: { type: Date, required: true, default: Date.now },
    mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
    reference: { type: String, default: '', trim: true },
    note: { type: String, default: '', trim: true },
    ledger_entry_id: { type: Schema.Types.ObjectId, ref: 'PartnerLedger', default: null },
    status: { type: String, enum: ['posted', 'reversed', 'void'], default: 'posted' },
    is_reversal: { type: Boolean, default: false },
    reversal_of: { type: Schema.Types.ObjectId, ref: 'PartnerAdvance', default: null },
    reversed_by_id: { type: Schema.Types.ObjectId, ref: 'PartnerAdvance', default: null },
    reversed_at: { type: Date, default: null },
    reversal_reason: { type: String, default: '' },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    client_uuid: { type: String, trim: true }
  },
  {
    collection: 'partner_advances',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

partnerAdvanceSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
partnerAdvanceSchema.index({ farm_id: 1, partnership_id: 1, advance_date: -1 });
partnerAdvanceSchema.index({ farm_id: 1, partnership_id: 1, status: 1 });
partnerAdvanceSchema.index({ farm_id: 1, partner_user_id: 1, advance_date: -1 });

export type PartnerAdvanceDoc = InferSchemaType<typeof partnerAdvanceSchema>;

const PartnerAdvance: Model<PartnerAdvanceDoc> =
  (mongoose.models.PartnerAdvance as Model<PartnerAdvanceDoc> | undefined) ??
  mongoose.model<PartnerAdvanceDoc>('PartnerAdvance', partnerAdvanceSchema);
export default PartnerAdvance;

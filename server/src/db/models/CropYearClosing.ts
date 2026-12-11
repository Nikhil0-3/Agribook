import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const carriedBalanceSchema = new Schema(
  {
    partnership_id: { type: Schema.Types.ObjectId, ref: 'Partnership', required: true },
    next_partnership_id: { type: Schema.Types.ObjectId, ref: 'Partnership', default: null },
    partner_user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    partner_name: { type: String, required: true, trim: true },
    balance_paise: { type: Number, required: true },
    closing_entry_id: { type: Schema.Types.ObjectId, ref: 'PartnerLedger', default: null },
    opening_entry_id: { type: Schema.Types.ObjectId, ref: 'PartnerLedger', default: null }
  },
  { _id: false }
);

const cropYearClosingSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    crop_year: { type: Number, required: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', default: null },
    next_cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', default: null },
    lock_id: { type: Schema.Types.ObjectId, ref: 'PeriodLock', required: true },
    closing_date: { type: Date, required: true },
    next_year_start_date: { type: Date, required: true },
    total_revenue_paise: { type: Number, default: 0 },
    total_expense_paise: { type: Number, default: 0 },
    net_paise: { type: Number, default: 0 },
    carried_balances: { type: [carriedBalanceSchema], default: [] },
    note: { type: String, default: '', trim: true },
    closed_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    closed_at: { type: Date, required: true, default: Date.now }
  },
  {
    collection: 'crop_year_closings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

cropYearClosingSchema.index({ farm_id: 1, cycle_id: 1, crop_year: 1 });

export type CropYearClosingDoc = InferSchemaType<typeof cropYearClosingSchema>;

const CropYearClosing: Model<CropYearClosingDoc> =
  (mongoose.models.CropYearClosing as Model<CropYearClosingDoc> | undefined) ??
  mongoose.model<CropYearClosingDoc>('CropYearClosing', cropYearClosingSchema);
export default CropYearClosing;

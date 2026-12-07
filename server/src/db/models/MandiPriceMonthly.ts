import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const mandiPriceMonthlySchema = new Schema(
  {
    commodity_key: { type: String, required: true, trim: true },
    commodity: { type: String, default: '', trim: true },
    district: { type: String, default: '', trim: true },
    market: { type: String, required: true, trim: true },
    month: { type: String, required: true, trim: true }, // "YYYY-MM"
    min_paise: { type: Number, required: true, min: 0 },
    max_paise: { type: Number, required: true, min: 0 },
    modal_paise: { type: Number, required: true, min: 0 },
    sample_count: { type: Number, required: true, min: 1 }
  },
  {
    collection: 'mandi_price_monthly',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

mandiPriceMonthlySchema.index(
  { commodity_key: 1, district: 1, market: 1, month: 1 },
  { unique: true }
);
mandiPriceMonthlySchema.index({ commodity_key: 1, market: 1, month: -1 });

export type MandiPriceMonthlyDoc = InferSchemaType<typeof mandiPriceMonthlySchema>;

const MandiPriceMonthly: Model<MandiPriceMonthlyDoc> =
  (mongoose.models.MandiPriceMonthly as Model<MandiPriceMonthlyDoc> | undefined) ??
  mongoose.model<MandiPriceMonthlyDoc>('MandiPriceMonthly', mandiPriceMonthlySchema);

export default MandiPriceMonthly;

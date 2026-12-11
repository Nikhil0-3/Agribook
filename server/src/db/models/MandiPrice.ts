import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const mandiPriceSchema = new Schema(
  {
    commodity: { type: String, required: true, trim: true },
    commodity_key: { type: String, required: true, trim: true },
    market: { type: String, required: true, trim: true },
    district: { type: String, default: '', trim: true },
    state: { type: String, default: '', trim: true },
    variety: { type: String, default: '', trim: true },
    grade: { type: String, default: '', trim: true },
    arrival_date: { type: Date, required: true },
    min_paise: { type: Number, default: 0, min: 0 },
    max_paise: { type: Number, default: 0, min: 0 },
    modal_paise: { type: Number, default: 0, min: 0 },
    unit: { type: String, default: 'quintal', trim: true },
    fetched_at: { type: Date, required: true, default: Date.now }
  },
  {
    collection: 'mandi_prices',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

mandiPriceSchema.index(
  { commodity_key: 1, market: 1, arrival_date: 1 },
  { unique: true }
);
mandiPriceSchema.index({ arrival_date: -1, commodity_key: 1 });
mandiPriceSchema.index({ commodity_key: 1, arrival_date: -1, modal_paise: -1 });
mandiPriceSchema.index({ market: 1, arrival_date: -1 });
mandiPriceSchema.index({ commodity_key: 1, district: 1, arrival_date: -1 });

export type MandiPriceDoc = InferSchemaType<typeof mandiPriceSchema>;

const MandiPrice: Model<MandiPriceDoc> =
  (mongoose.models.MandiPrice as Model<MandiPriceDoc> | undefined) ??
  mongoose.model<MandiPriceDoc>('MandiPrice', mandiPriceSchema);
export default MandiPrice;

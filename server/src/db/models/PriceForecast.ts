import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const priceForecastSchema = new Schema(
  {
    commodity_key: { type: String, required: true, trim: true },
    market: { type: String, required: true, trim: true },
    target_date: { type: Date, required: true },
    predicted_modal_paise: { type: Number, required: true, min: 0 },
    lower_paise: { type: Number, required: true, min: 0 },
    upper_paise: { type: Number, required: true, min: 0 },
    confidence: { type: String, enum: ['low', 'medium'], required: true },
    days_of_history: { type: Number, required: true, min: 60 },
    ma7_paise: { type: Number, required: true, min: 0 },
    ma28_paise: { type: Number, required: true, min: 0 },
    slope_paise_per_day: { type: Number, required: true },
    last_arrival_date: { type: Date, required: true },
    computed_at: { type: Date, required: true, default: Date.now }
  },
  {
    collection: 'price_forecasts',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

priceForecastSchema.index(
  { commodity_key: 1, market: 1, target_date: 1 },
  { unique: true }
);
priceForecastSchema.index({ commodity_key: 1, target_date: 1 });

export type PriceForecastDoc = InferSchemaType<typeof priceForecastSchema>;

const PriceForecast: Model<PriceForecastDoc> =
  (mongoose.models.PriceForecast as Model<PriceForecastDoc> | undefined) ??
  mongoose.model<PriceForecastDoc>('PriceForecast', priceForecastSchema);

export default PriceForecast;

import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const weatherCacheSchema = new Schema(
  {
    lat_round: { type: Number, required: true },
    lng_round: { type: Number, required: true },
    source: { type: String, enum: ['nasa', 'openweather'], required: true },
    date: { type: String, required: true, trim: true },
    payload: { type: Schema.Types.Mixed, required: true },
    fetched_at: { type: Date, required: true, default: Date.now }
  },
  {
    collection: 'weather_cache',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

weatherCacheSchema.index({ fetched_at: 1 }, { expireAfterSeconds: 43200 });

export type WeatherCacheDoc = InferSchemaType<typeof weatherCacheSchema>;

const WeatherCache: Model<WeatherCacheDoc> =
  (mongoose.models.WeatherCache as Model<WeatherCacheDoc> | undefined) ??
  mongoose.model<WeatherCacheDoc>('WeatherCache', weatherCacheSchema);
export default WeatherCache;

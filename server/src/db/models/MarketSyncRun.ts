import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const marketSyncRunSchema = new Schema(
  {
    started_at: { type: Date, required: true },
    finished_at: { type: Date, default: null },
    states: { type: [String], default: [] },
    pages_fetched: { type: Number, default: 0, min: 0 },
    rows_upserted: { type: Number, default: 0, min: 0 },
    distinct_commodities: { type: Number, default: 0, min: 0 },
    distinct_markets: { type: Number, default: 0, min: 0 },
    duration_ms: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['running', 'succeeded', 'no_data_from_source', 'failed'],
      required: true,
      default: 'running'
    },
    upstream_status: { type: Number, default: null },
    upstream_body_snippet: { type: String, default: '' },
    error: { type: String, default: '' }
  },
  {
    collection: 'market_sync_runs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

marketSyncRunSchema.index({ started_at: -1 });
marketSyncRunSchema.index({ status: 1, finished_at: -1 });

export type MarketSyncRunDoc = InferSchemaType<typeof marketSyncRunSchema>;

const MarketSyncRun: Model<MarketSyncRunDoc> =
  (mongoose.models.MarketSyncRun as Model<MarketSyncRunDoc>) ||
  mongoose.model<MarketSyncRunDoc>('MarketSyncRun', marketSyncRunSchema);

export default MarketSyncRun;

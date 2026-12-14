import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const yieldEstimateSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    plot_id: { type: Schema.Types.ObjectId, ref: 'Plot', required: true },
    crop_key: { type: String, required: true, trim: true },
    crop_name: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: ['ready', 'insufficient_data'],
      required: true,
      default: 'insufficient_data'
    },
    source: {
      type: String,
      enum: ['own_history', 'reference_table', ''],
      default: ''
    },
    reason: { type: String, default: '' },
    area_acres: { type: Number, default: 0, min: 0 },
    yield_kg_per_acre: { type: Number, default: 0, min: 0 },
    history_cycles_count: { type: Number, default: 0, min: 0 },
    low_kg: { type: Number, default: 0, min: 0 },
    expected_kg: { type: Number, default: 0, min: 0 },
    high_kg: { type: Number, default: 0, min: 0 },
    low_qtl: { type: Number, default: 0, min: 0 },
    expected_qtl: { type: Number, default: 0, min: 0 },
    high_qtl: { type: Number, default: 0, min: 0 },
    basis_line_en: { type: String, default: '' },
    basis_line_mr: { type: String, default: '' },
    basis_line_hi: { type: String, default: '' },
    computed_at: { type: Date, required: true, default: Date.now }
  },
  {
    collection: 'yield_estimates',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

yieldEstimateSchema.index({ farm_id: 1, cycle_id: 1 }, { unique: true });
yieldEstimateSchema.index({ farm_id: 1, plot_id: 1, crop_key: 1 });

export type YieldEstimateDoc = InferSchemaType<typeof yieldEstimateSchema>;

const YieldEstimate: Model<YieldEstimateDoc> =
  (mongoose.models.YieldEstimate as Model<YieldEstimateDoc> | undefined) ??
  mongoose.model<YieldEstimateDoc>('YieldEstimate', yieldEstimateSchema);

export default YieldEstimate;

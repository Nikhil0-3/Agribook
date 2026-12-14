import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const cropCycleSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    plot_id: { type: Schema.Types.ObjectId, ref: 'Plot', required: true },
    crop_id: { type: Schema.Types.ObjectId, ref: 'Crop', default: null },
    crop_name: { type: String, required: true, trim: true },
    variety: { type: String, default: '', trim: true },
    mode: { type: String, enum: ['batch', 'orchard'], default: 'batch' },
    season_label: { type: String, default: '', trim: true },
    planting_date: { type: Date, required: true, default: Date.now },
    expected_harvest_date: { type: Date, default: null },
    end_date: { type: Date, default: null },
    area: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['planned', 'active', 'harvested', 'settled'],
      default: 'active'
    },
    has_partnership: { type: Boolean, default: false },
    notes: { type: String, default: '' },
    damage_description: { type: String, default: '', trim: true },
    client_uuid: { type: String, trim: true }
  },
  {
    collection: 'crop_cycles',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

cropCycleSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
cropCycleSchema.index({ farm_id: 1, plot_id: 1, status: 1 });
cropCycleSchema.index({ farm_id: 1, season_label: 1 });
cropCycleSchema.index({ farm_id: 1, status: 1, updated_at: -1 });

export type CropCycleDoc = InferSchemaType<typeof cropCycleSchema>;

const CropCycle: Model<CropCycleDoc> =
  (mongoose.models.CropCycle as Model<CropCycleDoc> | undefined) ??
  mongoose.model<CropCycleDoc>('CropCycle', cropCycleSchema);

export default CropCycle;

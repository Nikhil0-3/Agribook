import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const plotSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    name: { type: String, required: true, trim: true },
    survey_no: { type: String, default: '', trim: true },
    area: { type: Number, default: 0, min: 0 },
    area_unit: { type: String, enum: ['guntha', 'acre', 'hectare'], default: 'guntha' },
    village: { type: String, default: '', trim: true },
    soil_type: { type: String, default: '', trim: true },
    ownership: { type: String, enum: ['owned', 'leased', 'sharecrop'], default: 'owned' },
    lease_rent_paise: { type: Number, default: 0, min: 0 },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    notes: { type: String, default: '' },
    client_uuid: { type: String, trim: true },
    is_active: { type: Boolean, default: true }
  },
  {
    collection: 'plots',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

plotSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);

export type PlotDoc = InferSchemaType<typeof plotSchema>;

const Plot: Model<PlotDoc> =
  (mongoose.models.Plot as Model<PlotDoc> | undefined) ??
  mongoose.model<PlotDoc>('Plot', plotSchema);
export default Plot;

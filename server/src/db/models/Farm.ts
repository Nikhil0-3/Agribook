import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const referenceYieldOverrideSchema = new Schema(
  {
    crop_key: { type: String, required: true, trim: true, lowercase: true },
    yield_kg_per_acre: { type: Number, required: true, min: 1 }
  },
  { _id: false }
);

const farmSettingsSchema = new Schema(
  {
    day_hours: { type: Number, default: 8 },
    overtime_multiplier: { type: Number, default: 1.5 },
    labour_advance_limit_paise: { type: Number, default: 0, min: 0 },
    transport_as_deduction: { type: Boolean, default: true },
    worker_self_mark: { type: Boolean, default: false },
    mandi_transport_paise_per_qtl_km: { type: Number, default: 300, min: 0 },
    road_distance_factor: { type: Number, default: 1.3, min: 1, max: 5 },
    orchard_year_start_month: { type: Number, default: 4, min: 1, max: 12 },
    expense_approval_threshold_paise: { type: Number, default: 1000000, min: 0 },
    reference_yields: { type: [referenceYieldOverrideSchema], default: [] }
  },
  { _id: false }
);

const farmSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, trim: true, lowercase: true },
    owner_user_id: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    village: { type: String, default: '', trim: true },
    taluka: { type: String, default: '', trim: true },
    district: { type: String, default: '', trim: true },
    state: { type: String, default: '', trim: true },
    area_unit: { type: String, enum: ['guntha', 'acre', 'hectare'], default: 'guntha' },
    language: { type: String, enum: ['mr', 'hi', 'en'], default: 'en' },
    plan: { type: String, default: 'free', trim: true },
    is_active: { type: Boolean, default: true },
    settings: { type: farmSettingsSchema, default: () => ({}) }
  },
  {
    collection: 'farms',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

farmSchema.index(
  { slug: 1 },
  { unique: true, partialFilterExpression: { slug: { $type: 'string' } } }
);

export type FarmDoc = InferSchemaType<typeof farmSchema>;

const Farm: Model<FarmDoc> =
  (mongoose.models.Farm as Model<FarmDoc> | undefined) ??
  mongoose.model<FarmDoc>('Farm', farmSchema);
export default Farm;

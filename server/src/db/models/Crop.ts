import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const localizedNamesSchema = new Schema(
  {
    en: { type: String, default: '', trim: true },
    mr: { type: String, default: '', trim: true },
    hi: { type: String, default: '', trim: true }
  },
  { _id: false }
);

const cropSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    names: { type: localizedNamesSchema, default: () => ({ en: '', mr: '', hi: '' }) },
    default_mode: { type: String, enum: ['batch', 'orchard'], default: 'batch' },
    sale_unit: { type: String, enum: ['kg', 'quintal', 'dozen', 'tonne'], default: 'kg' },
    is_perennial: { type: Boolean, default: false },
    typical_days: { type: Number, default: 90, min: 1 }
  },
  {
    collection: 'crops',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

export type CropDoc = InferSchemaType<typeof cropSchema>;

const Crop: Model<CropDoc> =
  (mongoose.models.Crop as Model<CropDoc> | undefined) ??
  mongoose.model<CropDoc>('Crop', cropSchema);
export default Crop;

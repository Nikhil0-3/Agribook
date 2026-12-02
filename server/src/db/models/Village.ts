import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const villageSchema = new Schema(
  {
    lgd_code: { type: Number },
    name: { type: String, required: true, trim: true },
    name_local: { type: String, default: '', trim: true },
    aliases: { type: [String], default: [] },
    district: { type: String, default: '', trim: true },
    subdistrict: { type: String, default: '', trim: true },
    state: { type: String, default: 'Maharashtra', trim: true },
    pincode: { type: String, default: '', trim: true },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    source: {
      type: String,
      enum: ['lgd', 'geonames', 'lgd+geonames', 'nominatim'],
      required: true,
      default: 'lgd'
    }
  },
  {
    collection: 'villages',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

villageSchema.index({ lgd_code: 1 }, { unique: true, sparse: true });
villageSchema.index({ name: 1 });
villageSchema.index({ name_local: 1 });
villageSchema.index({ pincode: 1 });
villageSchema.index({ aliases: 1 });
villageSchema.index({ district: 1, subdistrict: 1 });
villageSchema.index(
  { name: 'text', name_local: 'text', aliases: 'text', district: 'text', subdistrict: 'text' },
  { default_language: 'none' }
);

export type VillageDoc = InferSchemaType<typeof villageSchema>;

const Village: Model<VillageDoc> =
  (mongoose.models.Village as Model<VillageDoc> | undefined) ??
  mongoose.model<VillageDoc>('Village', villageSchema);

export default Village;

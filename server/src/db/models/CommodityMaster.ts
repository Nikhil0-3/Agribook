import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export const COMMODITY_CATEGORIES = [
  'vegetable',
  'fruit',
  'grain',
  'pulse',
  'spice',
  'other'
] as const;

export type CommodityCategory = (typeof COMMODITY_CATEGORIES)[number];

const localizedNamesSchema = new Schema(
  {
    en: { type: String, default: '', trim: true },
    mr: { type: String, default: '', trim: true },
    hi: { type: String, default: '', trim: true }
  },
  { _id: false }
);

const commodityMasterSchema = new Schema(
  {
    canonical_name: { type: String, required: true, trim: true },
    canonical_key: { type: String, required: true, trim: true, lowercase: true },
    names: { type: localizedNamesSchema, default: () => ({ en: '', mr: '', hi: '' }) },
    category: {
      type: String,
      enum: COMMODITY_CATEGORIES,
      required: true,
      default: 'other'
    },
    aliases: { type: [String], default: [] },
    is_active: { type: Boolean, default: true }
  },
  {
    collection: 'commodities',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

commodityMasterSchema.index({ canonical_key: 1 }, { unique: true });
commodityMasterSchema.index({ category: 1, canonical_name: 1 });
commodityMasterSchema.index({ aliases: 1 });

export type CommodityMasterDoc = InferSchemaType<typeof commodityMasterSchema>;

const CommodityMaster: Model<CommodityMasterDoc> =
  (mongoose.models.CommodityMaster as Model<CommodityMasterDoc> | undefined) ??
  mongoose.model<CommodityMasterDoc>('CommodityMaster', commodityMasterSchema);

export default CommodityMaster;

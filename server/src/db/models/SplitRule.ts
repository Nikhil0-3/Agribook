import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const splitRuleSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    partnership_id: { type: Schema.Types.ObjectId, ref: 'Partnership', required: true },
    category_id: { type: Schema.Types.ObjectId, ref: 'ExpenseCategory', required: true },
    bearer: { type: String, enum: ['both', 'farmer', 'partner'], required: true },
    farmer_pct: { type: Number, required: true, min: 0, max: 100 },
    partner_pct: { type: Number, required: true, min: 0, max: 100 },
    effective_from: { type: Date, required: true },
    effective_to: { type: Date, default: null },
    version: { type: Number, default: 1, min: 1 },
    previous_rule_id: { type: Schema.Types.ObjectId, ref: 'SplitRule', default: null },
    reason: { type: String, default: '' },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  {
    collection: 'split_rules',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

splitRuleSchema.index({ partnership_id: 1, category_id: 1, effective_from: 1 });

export type SplitRuleDoc = InferSchemaType<typeof splitRuleSchema>;

const SplitRule: Model<SplitRuleDoc> =
  (mongoose.models.SplitRule as Model<SplitRuleDoc> | undefined) ??
  mongoose.model<SplitRuleDoc>('SplitRule', splitRuleSchema);
export default SplitRule;

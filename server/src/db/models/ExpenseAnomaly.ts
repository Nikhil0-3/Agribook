import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const expectedRangeSchema = new Schema(
  {
    min: { type: Number, required: true, min: 0 },
    max: { type: Number, required: true, min: 0 }
  },
  { _id: false }
);

const expenseAnomalySchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    expense_id: { type: Schema.Types.ObjectId, ref: 'Expense', required: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    category_id: { type: Schema.Types.ObjectId, ref: 'ExpenseCategory', required: true },
    crop_key: { type: String, required: true, trim: true },
    area_unit: { type: String, enum: ['guntha', 'acre', 'hectare'], required: true },
    direction: { type: String, enum: ['high', 'low'], required: true },
    reason: { type: String, required: true, trim: true },
    expected_range_paise: { type: expectedRangeSchema, required: true },
    actual_paise: { type: Number, required: true, min: 0 },
    closed_cycles_count: { type: Number, required: true, min: 6 },
    status: { type: String, enum: ['active', 'dismissed'], default: 'active' },
    computed_at: { type: Date, required: true, default: Date.now },
    dismissed_at: { type: Date, default: null },
    dismissed_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    dismissal_reason: { type: String, default: '', trim: true }
  },
  {
    collection: 'expense_anomalies',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

expenseAnomalySchema.index({ farm_id: 1, expense_id: 1 }, { unique: true });
expenseAnomalySchema.index({ farm_id: 1, status: 1, computed_at: -1 });

export type ExpenseAnomalyDoc = InferSchemaType<typeof expenseAnomalySchema>;

const ExpenseAnomaly: Model<ExpenseAnomalyDoc> =
  (mongoose.models.ExpenseAnomaly as Model<ExpenseAnomalyDoc> | undefined) ??
  mongoose.model<ExpenseAnomalyDoc>('ExpenseAnomaly', expenseAnomalySchema);

export default ExpenseAnomaly;

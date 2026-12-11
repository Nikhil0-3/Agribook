import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const ruleSnapshotSchema = new Schema(
  {
    rule_id: { type: Schema.Types.ObjectId, ref: 'SplitRule', default: null },
    version: { type: Number, default: 0, min: 0 },
    farmer_pct: { type: Number, required: true, min: 0, max: 100 },
    partner_pct: { type: Number, required: true, min: 0, max: 100 },
    effective_from: { type: Date, required: true }
  },
  { _id: false }
);

const expenseAllocationSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    expense_id: { type: Schema.Types.ObjectId, ref: 'Expense', required: true, index: true },
    party_type: { type: String, enum: ['farmer', 'partner'], required: true },
    party_user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    share_pct: { type: Number, required: true, min: 0, max: 100 },
    amount_paise: { type: Number, required: true },
    rule_snapshot: { type: ruleSnapshotSchema, required: true }
  },
  {
    collection: 'expense_allocations',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

export type ExpenseAllocationDoc = InferSchemaType<typeof expenseAllocationSchema>;

const ExpenseAllocation: Model<ExpenseAllocationDoc> =
  (mongoose.models.ExpenseAllocation as Model<ExpenseAllocationDoc> | undefined) ??
  mongoose.model<ExpenseAllocationDoc>('ExpenseAllocation', expenseAllocationSchema);
export default ExpenseAllocation;

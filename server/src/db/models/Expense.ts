import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const expenseSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    plot_id: { type: Schema.Types.ObjectId, ref: 'Plot', default: null },
    category_id: { type: Schema.Types.ObjectId, ref: 'ExpenseCategory', required: true },
    description: { type: String, default: '' },
    amount_paise: { type: Number, required: true },
    quantity: { type: Number, default: 0, min: 0 },
    unit: { type: String, default: '', trim: true },
    rate_paise: { type: Number, default: 0, min: 0 },
    vendor_name: { type: String, default: '', trim: true },
    paid_by_user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    paid_from: { type: String, enum: ['cash', 'bank', 'upi', 'credit'], default: 'cash' },
    payment_ref: { type: String, default: '', trim: true },
    bill_no: { type: String, default: '', trim: true },
    bill_photo_url: { type: String, default: '' },
    bill_photo_key: { type: String, default: '' },
    expense_date: { type: Date, required: true, default: Date.now },
    crop_year: { type: Number, default: null },
    is_labour: { type: Boolean, default: false },
    attendance_ids: [{ type: Schema.Types.ObjectId, ref: 'Attendance' }],
    source: { type: String, enum: ['manual', 'attendance', 'import'], default: 'manual' },
    replaces_expense_id: { type: Schema.Types.ObjectId, ref: 'Expense', default: null },
    applied_split_rule_id: { type: Schema.Types.ObjectId, ref: 'SplitRule', default: null },
    applied_split_rule_version: { type: Number, default: 0, min: 0 },
    applied_split_mode: {
      type: String,
      enum: ['standard', 'area', 'farmer_only'],
      default: 'standard'
    },
    applied_split_label: { type: String, default: '' },
    shared_batch_id: { type: String, default: '', trim: true },
    client_uuid: { type: String, trim: true },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    status: {
      type: String,
      enum: ['draft', 'pending', 'posted', 'reversed', 'void'],
      default: 'posted'
    },
    requires_second_confirmation: { type: Boolean, default: false },
    pending_confirmer_role: { type: String, enum: ['', 'owner', 'partner'], default: '' },
    second_confirmed_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    second_confirmed_at: { type: Date, default: null },
    rejected_reason: { type: String, default: '' },
    is_reversal: { type: Boolean, default: false },
    reversal_of: { type: Schema.Types.ObjectId, ref: 'Expense', default: null },
    reversed_by_id: { type: Schema.Types.ObjectId, ref: 'Expense', default: null },
    reversed_at: { type: Date, default: null },
    reversal_reason: { type: String, default: '' },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null }
  },
  {
    collection: 'expenses',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

expenseSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
expenseSchema.index({ farm_id: 1, cycle_id: 1, status: 1 });
expenseSchema.index({ farm_id: 1, cycle_id: 1, crop_year: 1 });
expenseSchema.index({ cycle_id: 1, crop_year: 1 });
expenseSchema.index({ farm_id: 1, expense_date: -1, created_at: -1 });
expenseSchema.index({ farm_id: 1, status: 1, expense_date: -1, created_at: -1 });
expenseSchema.index({ farm_id: 1, updated_at: -1 });

export type ExpenseDoc = InferSchemaType<typeof expenseSchema>;

const Expense: Model<ExpenseDoc> =
  (mongoose.models.Expense as Model<ExpenseDoc> | undefined) ??
  mongoose.model<ExpenseDoc>('Expense', expenseSchema);
export default Expense;

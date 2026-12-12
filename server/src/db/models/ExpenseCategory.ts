import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const localizedNamesSchema = new Schema(
  {
    en: { type: String, default: '', trim: true },
    mr: { type: String, default: '', trim: true },
    hi: { type: String, default: '', trim: true }
  },
  { _id: false }
);

const expenseCategorySchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null, index: true },
    name: { type: String, required: true, trim: true },
    names: { type: localizedNamesSchema, default: () => ({ en: '', mr: '', hi: '' }) },
    group: {
      type: String,
      enum: [
        'seeds',
        'nutrition',
        'protection',
        'labour',
        'machinery',
        'irrigation',
        'transport',
        'packaging',
        'selling',
        'land',
        'other'
      ],
      required: true
    },
    default_bearer: { type: String, enum: ['both', 'farmer', 'partner'], default: 'both' },
    default_farmer_pct: { type: Number, default: 50, min: 0, max: 100 },
    default_partner_pct: { type: Number, default: 50, min: 0, max: 100 },
    is_labour: { type: Boolean, default: false },
    is_establishment: { type: Boolean, default: false },
    is_active: { type: Boolean, default: true },
    sort_order: { type: Number, default: 0 }
  },
  {
    collection: 'expense_categories',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

expenseCategorySchema.index({ farm_id: 1, name: 1 }, { unique: true });

export type ExpenseCategoryDoc = InferSchemaType<typeof expenseCategorySchema>;

const ExpenseCategory: Model<ExpenseCategoryDoc> =
  (mongoose.models.ExpenseCategory as Model<ExpenseCategoryDoc> | undefined) ??
  mongoose.model<ExpenseCategoryDoc>('ExpenseCategory', expenseCategorySchema);
export default ExpenseCategory;

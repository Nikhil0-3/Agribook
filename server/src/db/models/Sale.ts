import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const saleDeductionSchema = new Schema(
  {
    type: { type: String, required: true, trim: true },
    amount_paise: { type: Number, required: true, min: 0 },
    note: { type: String, default: '' }
  },
  { _id: false }
);

const saleSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    plot_id: { type: Schema.Types.ObjectId, ref: 'Plot', default: null },
    sale_date: { type: Date, required: true, default: Date.now },
    crop_year: { type: Number, default: null },
    buyer_name: { type: String, default: '', trim: true },
    buyer_type: {
      type: String,
      enum: ['trader', 'mandi', 'direct', 'export'],
      default: 'trader'
    },
    lot_no: { type: String, default: '', trim: true },
    grade: { type: String, enum: ['A', 'B', 'other'], default: 'A' },
    quantity: { type: Number, required: true },
    unit: { type: String, default: 'kg', trim: true },
    rate_paise: { type: Number, default: 0, min: 0 },
    gross_paise: { type: Number, required: true },
    deductions: { type: [saleDeductionSchema], default: [] },
    deductions_total_paise: { type: Number, default: 0 },
    net_paise: { type: Number, required: true },
    received_by_user_id: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    payment_status: { type: String, enum: ['unpaid', 'partial', 'paid'], default: 'unpaid' },
    receipt_photo_url: { type: String, default: '' },
    vehicle_no: { type: String, default: '', trim: true },
    client_uuid: { type: String, trim: true },
    status: { type: String, enum: ['draft', 'posted', 'reversed', 'void'], default: 'posted' },
    is_reversal: { type: Boolean, default: false },
    reversal_of: { type: Schema.Types.ObjectId, ref: 'Sale', default: null },
    reversed_by_id: { type: Schema.Types.ObjectId, ref: 'Sale', default: null },
    reversed_at: { type: Date, default: null },
    reversal_reason: { type: String, default: '' },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null }
  },
  {
    collection: 'sales',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

saleSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
saleSchema.index({ farm_id: 1, cycle_id: 1, status: 1 });
saleSchema.index({ farm_id: 1, cycle_id: 1, crop_year: 1 });
saleSchema.index({ cycle_id: 1, crop_year: 1 });
saleSchema.index({ farm_id: 1, status: 1, sale_date: -1, created_at: -1 });
saleSchema.index({ farm_id: 1, status: 1, payment_status: 1 });
saleSchema.index({ farm_id: 1, updated_at: -1 });

export type SaleDoc = InferSchemaType<typeof saleSchema>;

const Sale: Model<SaleDoc> =
  (mongoose.models.Sale as Model<SaleDoc> | undefined) ??
  mongoose.model<SaleDoc>('Sale', saleSchema);
export default Sale;

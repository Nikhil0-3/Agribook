import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const receiptSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    sale_id: { type: Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
    amount_paise: { type: Number, required: true, min: 0 },
    received_on: { type: Date, required: true, default: Date.now },
    mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
    reference: { type: String, default: '', trim: true },
    recorded_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    client_uuid: { type: String, trim: true },
    status: { type: String, enum: ['draft', 'posted', 'void'], default: 'posted' },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null }
  },
  {
    collection: 'receipts',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

export type ReceiptDoc = InferSchemaType<typeof receiptSchema>;

receiptSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
receiptSchema.index({ farm_id: 1, sale_id: 1, status: 1 });

const Receipt: Model<ReceiptDoc> =
  (mongoose.models.Receipt as Model<ReceiptDoc> | undefined) ??
  mongoose.model<ReceiptDoc>('Receipt', receiptSchema);
export default Receipt;

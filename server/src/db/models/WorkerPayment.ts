import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const workerPaymentSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    worker_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: ['settlement', 'advance', 'bonus', 'deduction'],
      required: true
    },
    amount_paise: { type: Number, required: true },
    mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
    payment_ref: { type: String, default: '', trim: true },
    payment_date: { type: Date, required: true, default: Date.now },
    covers_from: { type: Date, default: null },
    covers_to: { type: Date, default: null },
    paid_by_user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    notes: { type: String, default: '' },
    client_uuid: { type: String, trim: true },
    status: { type: String, enum: ['draft', 'posted', 'reversed', 'void'], default: 'posted' },
    is_reversal: { type: Boolean, default: false },
    reversal_of: { type: Schema.Types.ObjectId, ref: 'WorkerPayment', default: null },
    reversed_by_id: { type: Schema.Types.ObjectId, ref: 'WorkerPayment', default: null },
    reversed_at: { type: Date, default: null },
    reversal_reason: { type: String, default: '' },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null }
  },
  {
    collection: 'worker_payments',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

workerPaymentSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
workerPaymentSchema.index({ farm_id: 1, status: 1 });
workerPaymentSchema.index({ farm_id: 1, worker_id: 1, status: 1 });
workerPaymentSchema.index({ farm_id: 1, payment_date: -1 });

export type WorkerPaymentDoc = InferSchemaType<typeof workerPaymentSchema>;

const WorkerPayment: Model<WorkerPaymentDoc> =
  (mongoose.models.WorkerPayment as Model<WorkerPaymentDoc> | undefined) ??
  mongoose.model<WorkerPaymentDoc>('WorkerPayment', workerPaymentSchema);
export default WorkerPayment;

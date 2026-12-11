import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const workerRateSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    worker_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    wage_type: { type: String, enum: ['daily', 'hourly', 'piece'], required: true },
    daily_rate_paise: { type: Number, default: 0, min: 0 },
    hourly_rate_paise: { type: Number, default: 0, min: 0 },
    piece_rate_paise: { type: Number, default: 0, min: 0 },
    effective_from: { type: Date, required: true },
    note: { type: String, default: '', trim: true },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  {
    collection: 'worker_rates',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

workerRateSchema.index({ farm_id: 1, worker_id: 1, effective_from: -1 });
workerRateSchema.index({ farm_id: 1, worker_id: 1, effective_from: 1 }, { unique: true });

export type WorkerRateDoc = InferSchemaType<typeof workerRateSchema>;

const WorkerRate: Model<WorkerRateDoc> =
  (mongoose.models.WorkerRate as Model<WorkerRateDoc> | undefined) ??
  mongoose.model<WorkerRateDoc>('WorkerRate', workerRateSchema);
export default WorkerRate;

import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const periodLockSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    scope_type: { type: String, enum: ['month', 'season', 'year'], required: true },
    label: { type: String, required: true, trim: true },
    lock_date: { type: Date, required: true },
    crop_year: { type: Number, default: null },
    note: { type: String, default: '', trim: true },
    is_active: { type: Boolean, default: true, index: true },
    locked_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    locked_at: { type: Date, required: true, default: Date.now },
    unlocked_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    unlocked_at: { type: Date, default: null },
    unlock_reason: { type: String, default: '', trim: true }
  },
  {
    collection: 'period_locks',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

periodLockSchema.index({ farm_id: 1, is_active: 1, lock_date: -1 });

export type PeriodLockDoc = InferSchemaType<typeof periodLockSchema>;

const PeriodLock: Model<PeriodLockDoc> =
  (mongoose.models.PeriodLock as Model<PeriodLockDoc> | undefined) ??
  mongoose.model<PeriodLockDoc>('PeriodLock', periodLockSchema);
export default PeriodLock;

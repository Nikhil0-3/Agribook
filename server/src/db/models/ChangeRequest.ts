import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const changeRequestSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    entity_type: { type: String, required: true, trim: true },
    entity_id: { type: Schema.Types.ObjectId, default: null },
    action: { type: String, enum: ['create', 'update', 'void'], required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    requested_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requested_at: { type: Date, required: true, default: Date.now },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'withdrawn', 'expired'],
      default: 'pending'
    },
    decided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decided_at: { type: Date, default: null },
    decision_note: { type: String, default: '' },
    applied_at: { type: Date, default: null },
    client_uuid: { type: String, trim: true }
  },
  {
    collection: 'change_requests',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

changeRequestSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
changeRequestSchema.index({ farm_id: 1, status: 1, entity_id: 1 });

export type ChangeRequestDoc = InferSchemaType<typeof changeRequestSchema>;

const ChangeRequest: Model<ChangeRequestDoc> =
  (mongoose.models.ChangeRequest as Model<ChangeRequestDoc> | undefined) ??
  mongoose.model<ChangeRequestDoc>('ChangeRequest', changeRequestSchema);
export default ChangeRequest;

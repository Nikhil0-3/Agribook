import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const auditLogSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', default: null, index: true },
    user_id: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    impersonated_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    impersonation_reason: { type: String, default: '' },
    action: { type: String, required: true, trim: true },
    entity: { type: String, required: true, trim: true },
    entity_id: { type: String, default: null },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    source: { type: String, default: '' },
    ip: { type: String, default: '' },
    user_agent: { type: String, default: '' }
  },
  {
    collection: 'audit_logs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

auditLogSchema.index({ created_at: 1 }, { expireAfterSeconds: 730 * 24 * 60 * 60 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;

const AuditLog: Model<AuditLogDoc> =
  (mongoose.models.AuditLog as Model<AuditLogDoc> | undefined) ??
  mongoose.model<AuditLogDoc>('AuditLog', auditLogSchema);
export default AuditLog;

import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const statementVerificationSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true, index: true },
    report_type: {
      type: String,
      enum: ['bank_income', 'insurance_claim'],
      required: true
    },
    crop_year: { type: Number, default: null },
    head_hash: { type: String, required: true, trim: true },
    farm_name: { type: String, required: true, trim: true },
    crop_name: { type: String, default: '', trim: true },
    partner_name: { type: String, default: null },
    entry_count: { type: Number, default: 0, min: 0 },
    settlement_status: { type: String, default: null },
    attested_at: { type: Date, default: null },
    issued_at: { type: Date, required: true, default: Date.now }
  },
  {
    collection: 'statement_verifications',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

statementVerificationSchema.index({ head_hash: 1 }, { unique: true });
statementVerificationSchema.index({ farm_id: 1, cycle_id: 1, report_type: 1 });

export type StatementVerificationDoc = InferSchemaType<typeof statementVerificationSchema>;

const StatementVerification: Model<StatementVerificationDoc> =
  (mongoose.models.StatementVerification as Model<StatementVerificationDoc> | undefined) ??
  mongoose.model<StatementVerificationDoc>('StatementVerification', statementVerificationSchema);

export default StatementVerification;

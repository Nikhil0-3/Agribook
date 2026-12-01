import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const partnershipSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    partner_user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    partner_name: { type: String, required: true, trim: true },
    revenue_share_pct: { type: Number, required: true, min: 0, max: 100 },
    start_date: { type: Date, required: true, default: Date.now },
    end_date: { type: Date, default: null },
    status: { type: String, enum: ['draft', 'active', 'closed'], default: 'active' },
    approval_required: { type: Boolean, default: true },
    settled_at: { type: Date, default: null },
    settled_paise: { type: Number, default: 0 },
    settlement_note: { type: String, default: '' }
  },
  {
    collection: 'partnerships',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

partnershipSchema.index({ cycle_id: 1, partner_user_id: 1 }, { unique: true });

export type PartnershipDoc = InferSchemaType<typeof partnershipSchema>;

const Partnership: Model<PartnershipDoc> =
  (mongoose.models.Partnership as Model<PartnershipDoc> | undefined) ??
  mongoose.model<PartnershipDoc>('Partnership', partnershipSchema);
export default Partnership;

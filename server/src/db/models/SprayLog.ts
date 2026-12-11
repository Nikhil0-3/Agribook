import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const sprayLogSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    plot_id: { type: Schema.Types.ObjectId, ref: 'Plot', default: null },
    applied_on: { type: Date, required: true },
    chemical_name: { type: String, required: true, trim: true },
    dose: { type: Number, default: 0, min: 0 },
    dose_unit: { type: String, default: 'ml/L', trim: true },
    water_litres: { type: Number, default: 0, min: 0 },
    phi_days: { type: Number, required: true, min: 0 },
    safe_harvest_date: { type: Date, required: true },
    applied_by: { type: String, default: '', trim: true },
    notes: { type: String, default: '' },
    photo_url: { type: String, default: '' },
    client_uuid: { type: String, trim: true },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['posted', 'void'], default: 'posted' },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null }
  },
  {
    collection: 'spray_logs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

sprayLogSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
sprayLogSchema.index({ farm_id: 1, cycle_id: 1, status: 1, safe_harvest_date: -1 });
sprayLogSchema.index({ farm_id: 1, status: 1, safe_harvest_date: 1 });
sprayLogSchema.index({ farm_id: 1, applied_on: -1 });

export type SprayLogDoc = InferSchemaType<typeof sprayLogSchema>;

const SprayLog: Model<SprayLogDoc> =
  (mongoose.models.SprayLog as Model<SprayLogDoc> | undefined) ??
  mongoose.model<SprayLogDoc>('SprayLog', sprayLogSchema);

export default SprayLog;

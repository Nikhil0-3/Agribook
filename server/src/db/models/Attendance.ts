import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const attendanceSchema = new Schema(
  {
    farm_id: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    worker_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    cycle_id: { type: Schema.Types.ObjectId, ref: 'CropCycle', required: true },
    plot_id: { type: Schema.Types.ObjectId, ref: 'Plot', default: null },
    work_date: { type: Date, required: true },
    work_type: { type: String, default: '', trim: true },
    employer_type: { type: String, enum: ['farmer', 'partner'], default: 'farmer' },
    employer_user_id: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    day_fraction: { type: Number, enum: [1, 0.5, 0.25], default: 1 },
    start_time: { type: String, default: '', trim: true },
    end_time: { type: String, default: '', trim: true },
    break_minutes: { type: Number, default: 0, min: 0 },
    hours_worked: { type: Number, default: 0, min: 0 },
    wage_type: { type: String, enum: ['daily', 'hourly', 'piece'], default: 'daily' },
    rate_paise: { type: Number, default: 0, min: 0 },
    pieces: { type: Number, default: 0, min: 0 },
    wage_paise: { type: Number, default: 0, min: 0 },
    overtime_hours: { type: Number, default: 0, min: 0 },
    overtime_rate_paise: { type: Number, default: 0, min: 0 },
    overtime_paise: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['draft', 'submitted', 'approved', 'void'],
      default: 'draft'
    },
    void_reason: { type: String, default: '' },
    voided_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voided_at: { type: Date, default: null },
    notes: { type: String, default: '' },
    photo_url: { type: String, default: '' },
    client_uuid: { type: String, trim: true },
    created_by: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  {
    collection: 'attendance',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

attendanceSchema.index({ worker_id: 1, work_date: 1, cycle_id: 1 }, { unique: true });
attendanceSchema.index(
  { farm_id: 1, client_uuid: 1 },
  { unique: true, partialFilterExpression: { client_uuid: { $type: 'string' } } }
);
attendanceSchema.index({ farm_id: 1, cycle_id: 1, status: 1 });
attendanceSchema.index({ farm_id: 1, status: 1, work_date: -1 });
attendanceSchema.index({ farm_id: 1, worker_id: 1, work_date: -1 });

export type AttendanceDoc = InferSchemaType<typeof attendanceSchema>;

const Attendance: Model<AttendanceDoc> =
  (mongoose.models.Attendance as Model<AttendanceDoc> | undefined) ??
  mongoose.model<AttendanceDoc>('Attendance', attendanceSchema);
export default Attendance;

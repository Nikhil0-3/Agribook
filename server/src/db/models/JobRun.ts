import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const jobRunSchema = new Schema(
  {
    job: {
      type: String,
      enum: [
        'mandi-sync',
        'mandi-retention',
        'expire-requests',
        'overdue-receivables',
        'monthly-summary',
        'daily-expense-reminder',
        'balance-assert',
        'anomaly-scan',
        'forecast-refresh',
        'yield-refresh'
      ],
      required: true
    },
    status: {
      type: String,
      enum: ['queued', 'running', 'succeeded', 'failed'],
      required: true,
      default: 'queued'
    },
    accepted_at: { type: Date, required: true },
    started_at: { type: Date, default: null },
    finished_at: { type: Date, default: null },
    duration_ms: { type: Number, default: null, min: 0 },
    summary: { type: Schema.Types.Mixed, default: null },
    error: { type: String, default: '' }
  },
  {
    collection: 'job_runs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

jobRunSchema.index(
  { job: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['queued', 'running'] } }
  }
);
jobRunSchema.index({ accepted_at: -1 });

export type JobRunDoc = InferSchemaType<typeof jobRunSchema>;

const JobRun: Model<JobRunDoc> =
  (mongoose.models.JobRun as Model<JobRunDoc>) ||
  mongoose.model<JobRunDoc>('JobRun', jobRunSchema);

export default JobRun;

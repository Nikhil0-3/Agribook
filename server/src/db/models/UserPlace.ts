import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const userPlaceSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, required: true, trim: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    is_default: { type: Boolean, default: false },
    sort_order: { type: Number, default: 0 }
  },
  {
    collection: 'user_places',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
  }
);

export type UserPlaceDoc = InferSchemaType<typeof userPlaceSchema>;

const UserPlace: Model<UserPlaceDoc> =
  (mongoose.models.UserPlace as Model<UserPlaceDoc> | undefined) ??
  mongoose.model<UserPlaceDoc>('UserPlace', userPlaceSchema);
export default UserPlace;

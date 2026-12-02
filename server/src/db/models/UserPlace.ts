import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export const USER_PLACE_SOURCES = [
  'pinned',
  'lgd',
  'lgd_taluka_centre',
  'nominatim',
  'openweather',
  'manual'
] as const;

export type UserPlaceSource = (typeof USER_PLACE_SOURCES)[number];

const userPlaceSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, required: true, trim: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    source: { type: String, enum: USER_PLACE_SOURCES, default: 'manual', trim: true },
    accuracy_m: { type: Number, default: null, min: 0 },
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

import mongoose from "mongoose";

// One counter per network per clock hour (see utils/customerReviewRate.js).
// The hour is part of _id, so a leftover document from an earlier hour can
// never affect the count: the TTL index only tidies up.
const customerReviewRateSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);

customerReviewRateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("CustomerReviewRate", customerReviewRateSchema);

import mongoose from "mongoose";

// Visit log for the CS Geetika Mittal profile site (/cs-geetika-mittal).
// Deliberately NOT PageVisit: that collection feeds the shop's traffic and
// funnel reports, and this site is a separate business that may move to its
// own domain. Privacy: no IP address, no city/region, no user id -- only an
// anonymous per-browser id, the page, device class, country and the
// referring host.
const csVisitSchema = new mongoose.Schema(
  {
    path: { type: String, required: true, index: true },
    visitorId: { type: String, required: true, index: true },
    device: { type: String, enum: ["Mobile", "Tablet", "Desktop"], default: "Desktop" },
    country: { type: String, default: "" },
    // Referring host only (e.g. "www.google.com"); "" = direct or the site itself.
    referrer: { type: String, default: "" },
    // true on the first page view of a browsing session: counts "visits" and
    // is the only row whose referrer means anything.
    entry: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

csVisitSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export default mongoose.model("CsVisit", csVisitSchema);

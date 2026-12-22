import mongoose from "mongoose";

// Visit log for the Accounting Services pages (/accounting-services and /hi/accounting-services).
// Deliberately NOT PageVisit: that collection feeds the shop's traffic and
// funnel reports, and Accounting Services is a separate business. Privacy: no IP
// address, no city/region, no user id, no email/mobile, no full referrer URL --
// only an anonymous per-browser id, the page, device class, country, the
// referring host and (session entry only) the three allow-listed campaign tags.
const acVisitSchema = new mongoose.Schema(
  {
    path: { type: String, required: true, index: true },
    visitorId: { type: String, required: true, index: true },
    device: { type: String, enum: ["Mobile", "Tablet", "Desktop"], default: "Desktop" },
    country: { type: String, default: "" },
    // Referring host only (e.g. "www.google.com"); "" = direct or the site itself.
    referrer: { type: String, default: "" },
    // true on the first page view of a browsing session: counts "visits" and
    // is the only row whose referrer / campaign tags mean anything.
    entry: { type: Boolean, default: false },
    // utm_source / utm_medium / utm_campaign from the link that was clicked.
    // Lowercase [a-z0-9_-], max 40 chars, validated by the controller. "" = none.
    utmSource: { type: String, default: "" },
    utmMedium: { type: String, default: "" },
    utmCampaign: { type: String, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// One-year expiry. MongoDB's TTL monitor runs about once a minute, so deletion is
// not exact-to-the-second. The retention statement in the Privacy Policy is
// published only after legal review.
acVisitSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export default mongoose.model("AcVisit", acVisitSchema);

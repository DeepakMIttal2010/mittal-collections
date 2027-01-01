import mongoose from "mongoose";
import { LIMITS, REASON_CODES, REVIEW_TYPES, STATUSES } from "../utils/customerReviewConfig.js";

// Feedback left by anyone, without an account (see customerReviewConfig.js).
// Isolated on purpose: no product rating, loyalty or order code reads it.
//
// immutable: what the customer wrote can never be changed by an update, not
// even by a future admin route. Hiding personal details goes to
// publicTitle/publicText and leaves the original alone.

const historySchema = new mongoose.Schema(
  {
    action: { type: String, enum: ["submitted", "status", "redacted", "contact_cleared"], required: true },
    from: { type: String, default: null },
    to: { type: String, default: null },
    reasonCode: { type: String, enum: [...REASON_CODES, ""], default: "" },
    reason: { type: String, default: "", maxlength: LIMITS.reason },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    byName: { type: String, default: "customer" },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const fixed = (max) => ({ type: String, default: "", maxlength: max, immutable: true });

const customerReviewSchema = new mongoose.Schema(
  {
    reviewNo: { type: String, required: true, unique: true, immutable: true },
    requestId: { type: String, required: true, unique: true, immutable: true, select: false },

    type: { type: String, enum: REVIEW_TYPES, required: true, immutable: true },
    topics: { type: [String], default: [], immutable: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null, immutable: true },
    // What the customer typed when no product was picked.
    productText: fixed(LIMITS.productText),
    rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger, immutable: true },
    title: fixed(LIMITS.title),
    content: { type: String, required: true, maxlength: LIMITS.content, immutable: true },
    language: { type: String, enum: ["en", "hi"], default: "en" },

    // May be shown with the review, but only with publishConsent AND approval.
    name: { type: String, default: "", maxlength: LIMITS.name },
    location: { type: String, default: "", maxlength: LIMITS.location },

    // Private: admin only, never published. Not immutable, so they can be cleared later.
    mobile: { type: String, default: "" },
    email: { type: String, default: "", maxlength: LIMITS.email },
    orderNumber: { type: String, default: "", maxlength: LIMITS.orderNumber },
    wantsReply: { type: Boolean, default: false },

    // Agreement to store and use what was entered. Nothing is saved without it.
    detailsConsentAt: { type: Date, required: true, immutable: true },
    detailsConsentVersion: { type: String, required: true, immutable: true },

    // Agreement to show the review, rating, name and location on the website.
    // Without this the review is private feedback and cannot be approved.
    publishConsent: { type: Boolean, required: true, immutable: true },
    consentAt: { type: Date, default: null, immutable: true },
    consentVersion: { type: String, default: "", immutable: true },

    status: { type: String, enum: STATUSES, default: "pending" },
    // When it was rejected or deleted; null while pending or approved.
    closedAt: { type: Date, default: null },
    // The day the customer asked for removal. Once set, the review can no
    // longer be restored or changed, only deleted for good by the cleanup.
    removalRequestedAt: { type: Date, default: null },
    // Set only while the review is on the website. Nothing sets it before
    // Phase 3, which must also clear it when a review is taken down.
    publishedAt: { type: Date, default: null },
    isSeenByAdmin: { type: Boolean, default: false },
    // Set only when personal details were hidden; null means "use the original".
    publicTitle: { type: String, default: null },
    publicText: { type: String, default: null },

    // Append-only: only ever changed by $push in the same update as the
    // change it describes.
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

// No TTL index: the periods depend on the status, so utils/customerReviewCleanup.js
// does the deleting.
customerReviewSchema.index({ createdAt: -1 });
customerReviewSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model("CustomerReview", customerReviewSchema);

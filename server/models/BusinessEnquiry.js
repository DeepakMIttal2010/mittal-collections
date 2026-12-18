import mongoose from "mongoose";
import {
  BUSINESS_CATEGORIES,
  ENQUIRY_TYPES,
  STATUSES,
} from "../utils/businessEnquiryConfig.js";

// MCBP Phase 1: enquiry collection only (no seller accounts). New, isolated
// collection — nothing else in the app reads or writes it.
const historySchema = new mongoose.Schema(
  {
    from: { type: String, default: null },
    to: { type: String, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    byName: { type: String, default: "system" },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const noteSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, maxlength: 2000 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    byName: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const businessEnquirySchema = new mongoose.Schema(
  {
    referenceNo: { type: String, required: true, unique: true },
    requestId: { type: String, required: true, unique: true },

    name: { type: String, required: true, trim: true, maxlength: 100 },
    mobile: { type: String, required: true, trim: true },
    businessName: { type: String, required: true, trim: true, maxlength: 150 },
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 254 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    businessCategory: { type: String, required: true, enum: BUSINESS_CATEGORIES },
    businessCategoryOther: { type: String, default: "", maxlength: 100 },
    enquiryType: { type: String, required: true, enum: ENQUIRY_TYPES },
    description: { type: String, required: true, maxlength: 1000 },
    message: { type: String, default: "", maxlength: 1000 },

    details: {
      hasWebsite: { type: String, enum: ["yes", "no", undefined] },
      hasDomain: { type: String, enum: ["yes", "no", undefined] },
      approxProducts: { type: String, maxlength: 50 },
      requirements: { type: String, maxlength: 500 },
      productCategory: { type: String, maxlength: 100 },
      businessType: { type: String, enum: ["Manufacturer", "Wholesaler", "Retailer", "Other", undefined] },
    },

    status: { type: String, enum: STATUSES, default: "New" },
    followUpDate: { type: Date, default: null },
    // Append-only at the application level: only ever changed via $push in
    // the same findOneAndUpdate as the status change.
    statusHistory: { type: [historySchema], default: [] },
    internalNotes: { type: [noteSchema], default: [] },

    consent: {
      accepted: { type: Boolean, required: true },
      at: { type: Date, required: true },
      noticeVersion: { type: String, required: true },
    },

    // Owner-alert email outcome (no retry queue in Phase 1).
    notification: {
      status: { type: String, enum: ["pending", "sent", "failed", "skipped"], default: "pending" },
      at: { type: Date },
      errorType: { type: String, default: "" },
    },

    possibleDuplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: "BusinessEnquiry", default: null },

    lang: { type: String, enum: ["en", "hi"], default: "en" },
    // Keyed per-day hash only; never selected, never returned by any API.
    ipHash: { type: String, default: "", select: false },
  },
  { timestamps: true },
);

// No TTL index: automatic deletion is not approved (retention policy pending).
businessEnquirySchema.index({ createdAt: -1 });
businessEnquirySchema.index({ status: 1, createdAt: -1 });
businessEnquirySchema.index({ enquiryType: 1, createdAt: -1 });
businessEnquirySchema.index({ mobile: 1, createdAt: -1 });

export default mongoose.model("BusinessEnquiry", businessEnquirySchema);

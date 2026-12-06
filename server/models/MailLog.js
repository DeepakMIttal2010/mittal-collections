import mongoose from "mongoose";
import { MAIL_TYPES, MAIL_SKIP_REASONS, MAIL_NOTICES } from "../utils/mailTypes.js";

// A1 Mail Log (owner-approved 2026-12-04): one record per RECIPIENT of one
// email sent through config/mailer.js sendEmail(). A customer copy and the
// admin BCC copy of the same Brevo message are two records sharing sendId
// and messageId. The email body is never stored -- only what is needed to
// answer "which email went to whom, when, and did the provider accept it".
// Written by utils/mailLog.js; never awaited by the email flow.

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

const mailLogSchema = new mongoose.Schema(
  {
    // One per sendEmail() call; shared by every recipient of that call.
    sendId: { type: String, required: true },
    // Brevo's id for the message; null when the send failed or Brevo gave none.
    messageId: { type: String, default: null },
    // Null only on a "skipped" record of a customer who has no email address.
    recipient: {
      type: String,
      default: null,
      lowercase: true,
      trim: true,
      required: [
        function recipientRequired() {
          return this.status !== "skipped";
        },
        "recipient is required unless the email was skipped",
      ],
    },
    role: { type: String, enum: ["to", "bcc"], required: true },
    // Decided on the server: "admin" when the address is in ADMIN_NOTIFICATION_EMAIL.
    audience: { type: String, enum: ["customer", "admin"], required: true },
    type: { type: String, enum: MAIL_TYPES, default: "other" },
    // Already masked by utils/mailLog.js sanitizeSubject (max 200 characters).
    subject: { type: String, default: "", maxlength: 200 },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
    // Admin who composed it (Mailbox, stage B); null for automatic emails.
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    // v1: accepted by Brevo, or failed before/at Brevo. Delivery events later.
    // accepted / failed: an email was attempted. skipped (A1b): it was
    // deliberately not sent -- see reasonCode. Delivery events come later.
    status: { type: String, enum: ["accepted", "failed", "skipped"], required: true },
    // A1b: set on (and only on) skipped records.
    reasonCode: { type: String, enum: MAIL_SKIP_REASONS, default: null },
    // A1b: which review email (all have type "review_request"); null otherwise.
    notice: { type: String, enum: MAIL_NOTICES, default: null },
    failureReason: { type: String, default: null, maxlength: 200 },
    source: { type: String, enum: ["live", "brevo_import"], default: "live" },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    // A log write must never hang a request: if the database is unreachable,
    // give up after 2 seconds instead of Mongoose's default 10.
    bufferTimeoutMS: 2000,
  },
);

// A skipped record needs its reason; no other record may carry one.
mailLogSchema.pre("validate", function checkSkipReason() {
  if (this.status === "skipped" && !this.reasonCode) this.invalidate("reasonCode", "reasonCode is required for a skipped record");
  if (this.status !== "skipped" && this.reasonCode) this.invalidate("reasonCode", "reasonCode is only for skipped records");
});

// No duplicate records for one recipient of one send (recipient is lowercased).
mailLogSchema.index({ sendId: 1, recipient: 1 }, { unique: true });
// One record per recipient per Brevo message (also guards a future CSV
// import); only for records that have a messageId -- failed sends have none.
mailLogSchema.index(
  { messageId: 1, recipient: 1 },
  { unique: true, partialFilterExpression: { messageId: { $type: "string" } } },
);
// Retention: about one year (MongoDB removes expired records in the background).
mailLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: ONE_YEAR_SECONDS });
// The admin list's filters.
mailLogSchema.index({ recipient: 1, createdAt: -1 });
mailLogSchema.index({ user: 1, createdAt: -1 });
mailLogSchema.index({ order: 1, createdAt: -1 });

export default mongoose.models.MailLog || mongoose.model("MailLog", mailLogSchema);

import mongoose from "mongoose";

// One in-shop sale recorded via the QR/POS flow — can hold multiple
// products (a customer scanning several items into one cart), kept
// separate from Order since none of the shipping/delivery/payment-
// gateway workflow an online order has applies to an instant
// in-person handover.
const offlineSaleItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },

    // Snapshot at sale time, so the record stays accurate even if the
    // product is later renamed, repriced, or deleted.
    productName: {
      type: String,
      required: true,
    },

    // Which size variant was sold, if the product has variants — see
    // Product.js's variants field. Empty string for a non-variant product,
    // same convention Order.orderItems uses.
    size: {
      type: String,
      default: "",
    },

    quantity: {
      type: Number,
      required: true,
      min: 1,
    },

    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    // The product/variant's real catalog price at the moment of sale,
    // captured alongside unitPrice so a deviation is always auditable
    // later even if the product's price has since changed. Equal to
    // unitPrice on a normal sale; only diverges when a staff member
    // typed a different price in (haggling, a damaged-item discount,
    // a mistake) — see priceOverrideReason below, required by
    // posController.js whenever these two differ.
    originalPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    priceOverrideReason: {
      type: String,
      default: "",
      trim: true,
    },

    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false },
);

// "Credit" (udhaar) = goods handed over, money still owed. It is never
// money received: the books hold it as Customer Receivable until
// `payments` below brings it down.
export const POS_PAYMENT_METHODS = ["Cash", "UPI", "Card", "Credit"];
export const POS_RECEIPT_METHODS = ["Cash", "UPI", "Card"];

// One payment received later against a Credit sale.
const salePaymentSchema = new mongoose.Schema({
  amount: { type: Number, required: true, min: 0.01 },
  method: { type: String, enum: POS_RECEIPT_METHODS, required: true },
  // The day the money came in (may be earlier than the day it is typed in).
  receivedAt: { type: Date, required: true },
  note: { type: String, default: "", trim: true, maxlength: 200 },
  // Sent by the client once per form, so a double click or a retried
  // request can't record the same payment twice.
  requestId: { type: String, default: "" },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  recordedAt: { type: Date, default: Date.now },
});

const offlineSaleSchema = new mongoose.Schema(
  {
    items: {
      type: [offlineSaleItemSchema],
      required: true,
      validate: {
        validator: (items) => items.length > 0,
        message: "A sale must have at least one item",
      },
    },

    // Subtotal before any discount — kept alongside totalAmount so the
    // discount actually applied is always recoverable from the record.
    discountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },

    // Optional photo of the payment (UPI screenshot, card slip, etc.) as
    // proof of the transaction — Cloudinary URL, same as product images.
    paymentProofImage: {
      type: String,
      default: "",
    },

    paymentMethod: {
      type: String,
      enum: POS_PAYMENT_METHODS,
      required: true,
    },

    // Only ever filled for a Credit sale.
    payments: { type: [salePaymentSchema], default: [] },

    // `createdAt` is the SALE date everywhere (list, revenue, vouchers); a
    // back-dated sale is created with it set to the chosen day. This keeps
    // when the entry was really typed in. No default: Mongoose would fill
    // today's date into an older sale the next time it is edited.
    enteredAt: { type: Date },

    customerMobile: {
      type: String,
      default: "",
      trim: true,
    },

    customerName: {
      type: String,
      default: "",
      trim: true,
    },

    // Optional staff note about the sale; never printed on the bill.
    comment: { type: String, default: "", trim: true, maxlength: 500 },

    // Set only if customerMobile matched a registered account — used
    // to award loyalty points the same way an online order does.
    customerUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    loyaltyPointsAwarded: {
      type: Number,
      default: 0,
    },

    // Bumped every time an edit re-awards points, so each version's
    // award and reversal gets its own idempotency key.
    loyaltyRevision: {
      type: Number,
      default: 0,
    },

    soldBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Snapshot of the admin's own mobile at sale time — identifies
    // which staff member/device processed the sale even if that
    // admin's account details change later.
    soldByMobile: {
      type: String,
      default: "",
      trim: true,
    },

    // A completed sale had no way to be undone — a mis-scanned item or a
    // walk-away customer left stock permanently short with no way to get
    // it back through the app. Voiding restores stock and claws back any
    // loyalty points, same as a return, but keeps the sale document
    // itself (not deleted) as an audit trail of what happened.
    voided: {
      type: Boolean,
      default: false,
    },

    voidedAt: {
      type: Date,
      default: null,
    },

    voidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    voidReason: {
      type: String,
      default: "",
      trim: true,
    },

    // Set only when an already-recorded sale is later corrected (a
    // mis-scanned quantity, wrong price typed in) via updateOfflineSale
    // — items/totalAmount always reflect the CURRENT version; this is
    // just "was this touched after creation, by whom, and why," not a
    // full version history.
    lastEditedAt: {
      type: Date,
      default: null,
    },

    lastEditedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    editReason: {
      type: String,
      default: "",
      trim: true,
    },
  },
  {
    timestamps: true,
    id: false,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

const paise = (rupees) => Math.round((Number(rupees) || 0) * 100);

// Null for a sale paid on the spot, so nothing can mistake it for a debt.
offlineSaleSchema.virtual("amountReceived").get(function amountReceived() {
  if (this.paymentMethod !== "Credit") return null;
  return (this.payments || []).reduce((sum, p) => sum + paise(p.amount), 0) / 100;
});

offlineSaleSchema.virtual("outstandingAmount").get(function outstandingAmount() {
  if (this.paymentMethod !== "Credit") return null;
  return (paise(this.totalAmount) - paise(this.amountReceived)) / 100;
});

offlineSaleSchema.index({ createdAt: -1 });
offlineSaleSchema.index({ "items.product": 1 });

const OfflineSale = mongoose.model("OfflineSale", offlineSaleSchema);

export default OfflineSale;

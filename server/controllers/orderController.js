import Razorpay from "razorpay";
import crypto from "crypto";
import Order from "../models/Order.js";
import Coupon from "../models/Coupon.js";
import SiteSettings from "../models/SiteSettings.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import CartSnapshot from "../models/CartSnapshot.js";
import ReturnRequest, { OPEN_RETURN_STATUSES } from "../models/ReturnRequest.js";
import Ticket from "../models/Ticket.js";
import { notifyStockAlertSubscribers } from "./productController.js";
import { resolveFastDelivery } from "./deliveryController.js";
import {
  checkDeliveryEligibility,
  checkCachedEligibilityBatch,
  DELIVERY_UNAVAILABLE_MESSAGES,
} from "../utils/deliveryEligibility.js";
import {
  calculateDiscount,
  isEligibleForFirstOrderCoupon,
} from "./couponController.js";
import {
  getLoyaltySettings,
  pointsEarnedFor,
  maxRedeemablePoints,
  applyLoyaltyPointsChange,
  getSpendablePoints,
  eligibleEarnBase,
  pointsAvailableAtFor,
  refundRedeemedPoints,
  reverseOrderEarn,
  reverseReferralBonus,
} from "../utils/loyaltyPoints.js";
import { calculateDeliveryFee } from "../utils/shipping.js";
import { calculateBundleDiscount } from "../utils/bundleDiscount.js";
import { sendEmail } from "../config/mailer.js";
import { notifyUser } from "../utils/notify.js";
import { hasAdminPermission } from "../utils/adminAccess.js";
import { getDeliveryFeedbackInfo } from "../utils/deliveryFeedback.js";
import { runReviewEmails } from "../utils/reviewEmails.js";
import { reverseReviewBonusesForOrder } from "../utils/reviewBonus.js";
import { escapeHtml } from "../utils/escapeHtml.js";
import { loadSellerEmailBlock } from "../utils/sellerEmailBlock.js";
import OrderCost from "../models/OrderCost.js";
import { syncOrder, postSafely } from "../utils/accountingPosting.js";
import { lineReturnTerms } from "../utils/returnTerms.js";
import { getPendingPaymentConfig } from "../config/pendingPayment.js";
import {
  transactionsSupported,
  withOptionalTransaction,
  TransactionsUnavailableError,
} from "../utils/orderTransactions.js";
import {
  markOrderPaid,
  flagPaymentReview,
  sendPaymentReviewAlert,
  sendPaymentNotice,
  notifyPaymentConfirmed,
  NOTICE_LEASE_MS,
} from "../utils/orderPayment.js";

// Lazily constructed so a missing/blank key in dev doesn't crash the
// whole server at import time — only Razorpay-paid checkouts need it.
let razorpayInstance = null;
const getRazorpay = () => {
  if (!razorpayInstance) {
    razorpayInstance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayInstance;
};

// Order fields that are admin/system bookkeeping only: the payment review
// (incl. the admin's free-text note and admin user ids), Razorpay check
// state, email claim leases and admin read markers. Removed from every
// response a customer gets for their own order (my orders, order detail,
// create, verify payment); admins with the "orders" permission still see
// them via GET /api/orders/:id and the admin list. The customer pages use
// none of them. Tested by tests/order-customer-privacy.test.js -- add any
// new internal Order field here and there.
export const INTERNAL_ORDER_FIELDS = Object.freeze([
  "paymentReviewNeeded",
  "paymentReviewReason",
  "paymentReviewOtherReasons",
  "paymentReviewFlaggedAt",
  "paymentReviewResolvedAt",
  "paymentReviewResolvedBy",
  "paymentReviewNote",
  "extraPaymentIds",
  "mismatchedPayments",
  "paidAfterCancellation",
  "cancelledBy",
  "isSeenByAdmin",
  "paymentSource",
  "nextPaymentCheckAt",
  "paymentCheckFailures",
  "lastPaymentCheckError",
  "paymentNotices",
  "reviewNotices",
  "reviewRequestSent",
  "refundReference",
  "refundInitiatedBy",
  "refundEmailSentAt",
  "refundEmailClaimAt",
  "refundEmailSkippedAt",
]);

// A plain copy of the order (document or already-plain object) without
// INTERNAL_ORDER_FIELDS.
const toCustomerOrder = (order) => {
  if (!order) return order;
  const obj = typeof order.toObject === "function" ? order.toObject() : { ...order };
  for (const field of INTERNAL_ORDER_FIELDS) delete obj[field];
  return obj;
};

// Shared by createOrder's clientRequestId fast-path (a retry that
// arrives after the original request already finished) and its
// duplicate-key race handler (two truly concurrent submissions both
// reaching Order.create() — see the unique index on
// {user, clientRequestId} in Order.js) — both hand back the order that
// actually won, shaped the same way a fresh 201 response is.
const buildOrderResponse = (order) => ({
  success: true,
  order: toCustomerOrder(order),
  razorpayOrder:
    order.paymentMethod === "Razorpay" && order.razorpayOrderId
      ? {
          id: order.razorpayOrderId,
          amount: Math.round(order.totalPrice * 100),
          currency: "INR",
        }
      : null,
  razorpayKeyId: order.paymentMethod === "Razorpay" ? process.env.RAZORPAY_KEY_ID : null,
});

// 400 body for an order whose delivery PIN can't be ordered to — see
// utils/deliveryEligibility.js. Carries both languages so checkout can
// show the customer's one.
const sendDeliveryUnavailable = (res, eligibility) => {
  const copy = DELIVERY_UNAVAILABLE_MESSAGES[eligibility.reason] || DELIVERY_UNAVAILABLE_MESSAGES.not_serviceable;

  return res.status(400).json({
    success: false,
    code: "DELIVERY_UNAVAILABLE",
    reason: eligibility.reason,
    message: copy.en,
    messageHi: copy.hi,
  });
};

// Computes per-item return eligibility (whether the product allows
// returns at all, and whether "deliveredAt + return period" hasn't
// passed yet) and attaches it as `returnInfo` on each order item, so
// the client never has to duplicate this date math.
//
// It also says what has already been filed for each line (OR-01/OR-04,
// My Orders audit 2026-11-27) -- without it, after a reload an item with
// an open or fully refunded return offered "Return this item" again and
// the request then failed, and the form offered the full line quantity:
//   openReturn   { status, quantity } of a Requested/Approved/Picked Up return, or null
//   refundedQty  quantity already refunded
//   remainingQty line quantity minus open and refunded returns
// counted the same way createReturnRequest checks a new request (by
// product AND size; Rejected returns use up nothing), which stays the
// actual gate.
const attachReturnEligibility = async (orders) => {
  const settings = await SiteSettings.findOne();
  const defaultDays = settings?.defaultReturnPeriodDays ?? 7;

  const wasArray = Array.isArray(orders);
  const list = wasArray ? orders : [orders];

  const returns = await ReturnRequest.find({
    order: { $in: list.map((order) => order._id) },
    status: { $ne: "Rejected" },
  })
    .select("order product size quantity status createdAt")
    .sort({ createdAt: 1 })
    .lean();

  const lineKey = (orderId, productId, size) => `${orderId}|${productId}|${size || ""}`;
  const filedByLine = new Map();
  for (const r of returns) {
    const key = lineKey(r.order, r.product, r.size);
    const filed = filedByLine.get(key) || { openReturn: null, openQty: 0, refundedQty: 0 };
    if (r.status === "Refunded") {
      filed.refundedQty += r.quantity || 0;
    } else if (OPEN_RETURN_STATUSES.includes(r.status)) {
      filed.openQty += r.quantity || 0;
      filed.openReturn = { status: r.status, quantity: r.quantity || 0 };
    }
    filedByLine.set(key, filed);
  }

  const decorated = list.map((order) => {
    const obj = order.toObject ? order.toObject() : order;

    obj.orderItems = (obj.orderItems || []).map((item, index) => {
      const product = item.product;
      const isPopulated = product && typeof product === "object";
      // A product deleted since the order: populate leaves null, but the
      // line still has its product id (kept by Mongoose as the populated
      // path's original value) for matching returns and for the page.
      const productGone = !isPopulated;
      const originalProductId = order.orderItems?.[index]?.populated?.("product");

      // The terms the line was sold with; older lines read the product.
      const { isReturnable: isReturnableProduct, periodDays } = lineReturnTerms(
        item,
        isPopulated ? product : null,
        defaultDays,
      );

      let deadline = null;
      let eligible = false;

      if (obj.orderStatus === "Delivered" && obj.deliveredAt && isReturnableProduct) {
        deadline = new Date(obj.deliveredAt);
        deadline.setDate(deadline.getDate() + periodDays);
        eligible = new Date() <= deadline;
      }

      const productId = isPopulated ? product._id : (originalProductId ?? product);
      const filed = filedByLine.get(lineKey(obj._id, productId, item.size)) || {
        openReturn: null,
        openQty: 0,
        refundedQty: 0,
      };
      const remainingQty = Math.max(0, (item.quantity || 0) - filed.openQty - filed.refundedQty);
      const returnableNow = eligible && !filed.openReturn && remainingQty > 0;
      // createReturnRequest refuses a product that no longer exists (OR-09):
      // inside the window the page sends the customer to us instead.
      eligible = returnableNow && !productGone;
      const contactToReturn = returnableNow && productGone;

      return {
        ...item,
        product: productId,
        returnInfo: {
          isReturnable: isReturnableProduct,
          periodDays,
          deadline,
          eligible,
          openReturn: filed.openReturn,
          refundedQty: filed.refundedQty,
          remainingQty,
          contactToReturn,
        },
      };
    });

    return obj;
  });

  return wasArray ? decorated : decorated[0];
};

// Hi copy is only used for the email (subjectHi/bodyHi below) -- the
// in-app notification (notifyUser call in sendOrderStatusNotification)
// stays English-only, same scope as the rest of this round's
// localization pass (customer-facing emails first).
const ORDER_STATUS_MESSAGES = {
  Processing: {
    subject: "Your order is being processed",
    subjectHi: "आपका ऑर्डर प्रोसेस हो रहा है",
    body: "Your order is now being processed and will be shipped soon.",
    bodyHi: "आपका ऑर्डर अभी प्रोसेस हो रहा है और जल्द ही भेजा जाएगा।",
  },
  Shipped: {
    subject: "Your order has shipped",
    subjectHi: "आपका ऑर्डर भेज दिया गया है",
    body: "Your order is on its way!",
    bodyHi: "आपका ऑर्डर रास्ते में है!",
  },
  Delivered: {
    subject: "Your order has been delivered",
    subjectHi: "आपका ऑर्डर डिलीवर हो गया है",
    body: "Your order has been delivered. We hope you love it!",
    bodyHi: "आपका ऑर्डर डिलीवर हो गया है। हमें उम्मीद है आपको पसंद आएगा!",
  },
  // A COD or unpaid order: no money to give back (OR-08).
  Cancelled: {
    subject: "Your order has been cancelled",
    subjectHi: "आपका ऑर्डर रद्द कर दिया गया है",
    body: "Your order has been cancelled. If you used loyalty points or a first-order coupon on this order, they're available in your account again.",
    bodyHi: "आपका ऑर्डर रद्द कर दिया गया है। अगर इस ऑर्डर पर आपने लॉयल्टी पॉइंट्स या फर्स्ट-ऑर्डर कूपन इस्तेमाल किया था, तो वे आपके अकाउंट में फिर से उपलब्ध हैं।",
  },
};

// OR-08 (wording final 2026-11-29): a cancelled order the customer paid
// for online. The refund is initiated within 1-2 days; the exact amount is
// emailed once a Full Admin marks it initiated (REFUND_INITIATED_MESSAGE).
const CANCELLED_PAID_MESSAGE = {
  subject: "Your order has been cancelled",
  subjectHi: "आपका ऑर्डर रद्द कर दिया गया है",
  body: "Your order has been cancelled. As you paid online, we will initiate your refund within 1–2 days. Once it is initiated, we'll email you the exact refund amount, and it should reach your original payment method within 5–7 business days. If you used loyalty points or a first-order coupon on this order, they're available in your account again.",
  bodyHi: "आपका ऑर्डर रद्द कर दिया गया है। आपने ऑनलाइन भुगतान किया था, इसलिए हम 1–2 दिनों के भीतर आपका रिफंड शुरू करेंगे। रिफंड शुरू होने पर हम आपको उसकी सही राशि ईमेल करेंगे, और राशि 5–7 कार्यदिवसों के भीतर आपके मूल भुगतान माध्यम में वापस आ जानी चाहिए। अगर इस ऑर्डर पर आपने लॉयल्टी पॉइंट्स या फर्स्ट-ऑर्डर कूपन इस्तेमाल किया था, तो वे आपके अकाउंट में फिर से उपलब्ध हैं।",
};

const formatRupees = (amount) => `₹${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;

const refundInitiatedMessage = (amount) => ({
  subject: "Refund initiated for your order",
  subjectHi: "आपके ऑर्डर का रिफंड शुरू कर दिया गया है",
  body: `We have initiated a refund of ${formatRupees(amount)} to your original payment method for this order. It should be credited within 5–7 business days, depending on your bank or payment provider.`,
  bodyHi: `हमने इस ऑर्डर के लिए ${formatRupees(amount)} का रिफंड आपके मूल भुगतान माध्यम में शुरू कर दिया है। आपके बैंक या भुगतान सेवा प्रदाता के अनुसार, राशि 5–7 कार्यदिवसों के भीतर वापस आ जानी चाहिए।`,
});

// The customer's email about an order, in their language. Resolves true
// once sent, false when the customer has no email; rejects if sending
// fails (callers decide whether to wait for it).
const emailCustomerAboutOrder = async (order, message) => {
  const customer = await User.findById(order.user).select("name email preferredLanguage");
  if (!customer?.email) return false;

  const isHindi = customer.preferredLanguage === "hi";

  await sendEmail({
    meta: { type: "order_status", userId: order.user?._id ?? order.user, orderId: order._id },
    to: customer.email,
    bcc: process.env.ADMIN_NOTIFICATION_EMAIL,
    subject: isHindi ? message.subjectHi : message.subject,
    html: isHindi
      ? `
          <p>नमस्ते ${escapeHtml(customer.name || "")},</p>
          <p>${message.bodyHi}</p>
          <p>ऑर्डर आईडी: ${order._id}</p>
          <p><a href="${process.env.CLIENT_URL}/my-orders/${order._id}">अपना ऑर्डर देखें</a></p>
        `
      : `
          <p>Hi ${escapeHtml(customer.name || "there")},</p>
          <p>${message.body}</p>
          <p>Order ID: ${order._id}</p>
          <p><a href="${process.env.CLIENT_URL}/my-orders/${order._id}">View your order</a></p>
        `,
  });
  return true;
};

// An in-app notification in the customer's language (OR-08). Notifications
// have one title/message, so the text is picked when it is created, from
// the customer's preferredLanguage. Only the OR-08 refund messages use this
// so far; the other status notifications stay English (OR-05).
const notifyCustomerInLanguage = async (order, { title, titleHi, message, messageHi }) => {
  const customer = await User.findById(order.user).select("preferredLanguage").lean();
  const isHindi = customer?.preferredLanguage === "hi";
  notifyUser({
    userId: order.user,
    type: "order_status",
    title: isHindi ? titleHi : title,
    message: isHindi ? messageHi : message,
    link: `/my-orders/${order._id}`,
  });
};

// Shared by every path that needs to tell a customer their order's status
// changed (or re-tell them, for the same status) — the in-app notification
// bell plus an email, both keyed off ORDER_STATUS_MESSAGES. Fire-and-forget:
// callers don't await this, matching the existing behavior at each call site.
const sendOrderStatusNotification = (order, status) => {
  const statusMessage =
    status === "Cancelled" && order.isPaid === true
      ? CANCELLED_PAID_MESSAGE
      : ORDER_STATUS_MESSAGES[status];

  if (!statusMessage) return;

  if (statusMessage === CANCELLED_PAID_MESSAGE) {
    notifyCustomerInLanguage(order, {
      title: statusMessage.subject,
      titleHi: statusMessage.subjectHi,
      message: `Refund will be initiated within 1–2 days. Order ID: ${order._id}`,
      messageHi: `रिफंड 1–2 दिनों के भीतर शुरू किया जाएगा। ऑर्डर आईडी: ${order._id}`,
    }).catch((error) => console.error("Order Status Notification Error:", error?.name || "Error"));
  } else {
    notifyUser({
      userId: order.user,
      type: "order_status",
      title: statusMessage.subject,
      message: `Order ID: ${order._id}`,
      link: `/my-orders/${order._id}`,
    });
  }

  emailCustomerAboutOrder(order, statusMessage).catch((error) =>
    console.error("Order Status Email Error:", error),
  );
};


// Re-derives price/name/image from the database and validates quantity —
// req.body.orderItems is never trusted for anything that affects money or
// inventory. Without this, a client could submit an arbitrary price (get
// any product for ₹1) or a negative quantity (reserveStock's `$inc:
// {stock: -item.quantity}` would then *increase* stock while totalPrice
// gets clamped to 0 by the Math.max below — a free order that also
// inflates inventory). `product` and `size` (which item/variant they
// want) still come from the client; everything else that matters is
// re-derived here.
const verifyOrderItems = async (rawItems) => {
  const productIds = rawItems.map((item) => item.product);
  // Soft-deleted (isActive: false) and in-store-only (visibility:
  // "offline") products were still fetchable here even though every
  // *listing* endpoint already excludes them — a bookmarked/shared
  // product-detail URL, or a crafted request straight to this API,
  // could place a real order for a product the admin thought they'd
  // pulled from sale. Excluding them here routes to the same "no
  // longer available" response the code already gives for a genuinely
  // missing product, below.
  const products = await Product.find({
    _id: { $in: productIds },
    isActive: true,
    visibility: { $ne: "offline" },
  });
  const productById = new Map(products.map((p) => [p._id.toString(), p]));

  const verified = [];

  for (const item of rawItems) {
    const quantity = Number(item.quantity);

    if (!Number.isInteger(quantity) || quantity <= 0) {
      return {
        success: false,
        message: `Invalid quantity for "${item.name || "an item"}".`,
      };
    }

    const product = productById.get(String(item.product));

    if (!product) {
      return {
        success: false,
        message: `"${item.name || "An item"}" is no longer available.`,
      };
    }

    let price;
    let stock;

    if (item.size) {
      const variant = product.variants.find((v) => v.size === item.size);

      if (!variant) {
        return {
          success: false,
          message: `"${product.name}" is no longer available in size "${item.size}".`,
        };
      }

      price = variant.price;
      stock = variant.stock;
    } else if (product.variants?.length > 0) {
      // A sized product's top-level price/stock only mirror the first
      // size / the sum of all sizes. Accepting it without a size charged
      // the first size's price, reserved stock from the summed total
      // only (silently undone on the next product save, which re-sums
      // the variants) and left the order with no size to ship. Every
      // storefront add-to-cart already sends a size for these.
      return {
        success: false,
        message: `Please choose a size for "${product.name}".`,
      };
    } else {
      price = product.price;
      stock = product.stock;
    }

    // The DB price is the one charged, so it is the one checked: a ₹0 (or
    // otherwise unusable) price saved before the product form refused it
    // must not become a free order. Runs before reserveStock, so nothing
    // is decremented for a refused item (admin audit PI-01).
    if (!(Number.isFinite(price) && price > 0)) {
      return {
        success: false,
        message: `"${product.name}" isn't available to order right now.`,
      };
    }

    if (stock < quantity) {
      return {
        success: false,
        message: `Sorry, "${product.name}" doesn't have enough stock available.`,
      };
    }

    verified.push({
      product: product._id,
      name: product.name,
      image: product.image,
      price,
      quantity,
      size: item.size || "",
      // Return terms sold with (OR-02); createOrder turns the product's
      // window (0 = the site default) into the number of days in force.
      isReturnable: product.isReturnable !== false,
      productReturnPeriodDays: product.returnPeriodDays || 0,
      localDeliveryOnly: product.localDeliveryOnly,
      // Not part of Order.orderItems' schema (Mongoose strict mode drops
      // them from the Order document); read only by the OrderCost
      // snapshot taken right after Order.create() in createOrder.
      unitPurchasePrice: item.size
        ? product.variants.find((v) => v.size === item.size)?.purchasePrice || 0
        : product.purchasePrice || 0,
      unitMiscExpenses: product.miscExpenses || 0,
    });
  }

  return { success: true, items: verified };
};

// Atomically reserve stock for every item. If any item doesn't have enough
// stock, roll back the items already reserved and return that item's name.
// For a variant item (item.size set), both the specific variant's stock
// AND the top-level stock (kept as a sum-of-variants rollup, see
// Product.js) are decremented in the same update, matched via
// arrayFilters so a same-named size on another product can't collide.
//
// `session` (optional) runs every write inside the caller's transaction.
const reserveStock = async (orderItems, { session = null } = {}) => {
  const reserved = [];

  for (const item of orderItems) {
    const updated = item.size
      ? await Product.findOneAndUpdate(
          {
            _id: item.product,
            stock: { $gte: item.quantity },
            variants: {
              $elemMatch: { size: item.size, stock: { $gte: item.quantity } },
            },
          },
          { $inc: { stock: -item.quantity, "variants.$[v].stock": -item.quantity } },
          { new: true, arrayFilters: [{ "v.size": item.size }], session },
        )
      : await Product.findOneAndUpdate(
          { _id: item.product, stock: { $gte: item.quantity } },
          { $inc: { stock: -item.quantity } },
          { new: true, session },
        );

    if (!updated) {
      // One batched call instead of one restoreStock() invocation per
      // already-reserved item -- restoreStock already loops internally,
      // so the per-item wrapping here only added N extra round trips on
      // a path that can already have several items reserved before a
      // later one runs out of stock (N+1 audit, 2026-10-13).
      await restoreStock(reserved, { session });

      return { success: false, failedItemName: item.name };
    }

    reserved.push({
      product: item.product,
      quantity: item.quantity,
      size: item.size,
    });
  }

  return { success: true };
};

// Each order item is an independent atomic $inc on its own product doc
// (or its own variant sub-document) -- unlike reserveStock below, there's
// no early-exit-on-failure/rollback invariant linking one item to the
// next, so firing all the updates concurrently is safe and cuts an
// N-item order's restore from N sequential round trips to one wall-clock
// round trip (N+1 audit, 2026-10-13).
//
// Inside a transaction (`session` set) the updates run one after another —
// a session can't carry concurrent operations — and the back-in-stock
// emails are NOT sent: the products that came back are returned instead,
// for the caller to pass to notifyRestocked() once the transaction has
// actually committed (a rolled-back restock must not email anyone).
const restockOne = (item, session) =>
  item.size
    ? Product.findOneAndUpdate(
        { _id: item.product, "variants.size": item.size },
        { $inc: { stock: item.quantity, "variants.$[v].stock": item.quantity } },
        { new: true, arrayFilters: [{ "v.size": item.size }], session },
      )
    : Product.findByIdAndUpdate(
        item.product,
        { $inc: { stock: item.quantity } },
        { new: true, session },
      );

const cameBackInStock = (product, item) =>
  product && product.stock - item.quantity <= 0 && product.stock > 0;

export const notifyRestocked = (products) => {
  products.forEach((product) =>
    notifyStockAlertSubscribers(product).catch((error) =>
      console.error("Notify Stock Alert Subscribers Error:", error),
    ),
  );
};

export const restoreStock = async (orderItems, { session = null } = {}) => {
  if (session) {
    const restocked = [];

    for (const item of orderItems) {
      const product = await restockOne(item, session);
      if (cameBackInStock(product, item)) restocked.push(product);
    }

    return restocked;
  }

  await Promise.all(
    orderItems.map(async (item) => {
      const product = await restockOne(item, null);
      if (cameBackInStock(product, item)) notifyRestocked([product]);
    }),
  );

  return [];
};

// Everything a cancellation gives back, for any order: stock (minus what
// already came back through a return), redeemed points, points already
// earned from it, the one-time first-order coupon, and a referral bonus
// this order triggered. Shared by the admin Cancel action and the
// pending-payment cron, and meant to run inside the same transaction as
// the status claim — so the order is never Cancelled with its stock still
// out, or the other way round. Returns the products that came back in
// stock (see restoreStock).
// The order's lines minus what already came back through a return: a
// delivered order can be cancelled after part of it was returned, and that
// quantity is already back on the shelf (returnController restocks it).
const itemsStillOut = async (order, session) => {
  const returned = await ReturnRequest.find({ order: order._id, stockRestored: true })
    .select("product size quantity")
    .session(session)
    .lean();
  const lineKey = (x) => `${x.product}|${x.size || ""}`;
  const backByLine = new Map();
  returned.forEach((r) => backByLine.set(lineKey(r), (backByLine.get(lineKey(r)) || 0) + r.quantity));
  return order.orderItems
    .map((item) => {
      const back = Math.min(backByLine.get(lineKey(item)) || 0, item.quantity);
      backByLine.set(lineKey(item), (backByLine.get(lineKey(item)) || 0) - back);
      return { ...(item.toObject?.() ?? item), quantity: item.quantity - back };
    })
    .filter((item) => item.quantity > 0);
};

// An order that already left the shop: cancelling it doesn't bring the
// parcel back, so its stock waits for resolveStockReturn (PR-7, OP-01).
const LEFT_SHOP_STATUSES = ["Shipped", "Delivered"];

const releaseOrderResources = async (
  order,
  { session = null, refundDescription = `Refund for cancelled order ${order._id}`, restock = true } = {},
) => {
  const restocked = restock ? await restoreStock(await itemsStillOut(order, session), { session }) : [];

  // Give back any points spent on this order, into the batches they came
  // from...
  if (order.pointsRedeemed > 0) {
    await refundRedeemedPoints({ order, session, description: refundDescription });
  }

  // ...and take back points already credited from it (a delivered order
  // cancelled after its return window). Points still pending are simply
  // never credited — the credit job only credits Delivered orders.
  await reverseOrderEarn({ order, session });

  // ...and any review bonus paid on it (a review of a cancelled order
  // keeps nothing — see utils/reviewBonus.js)...
  await reverseReviewBonusesForOrder({ order, reason: "Order cancelled", session });

  // ...and give back their one-time first-order-coupon eligibility
  // if this order is the one that claimed it (createOrder sets
  // firstOrderCouponApplied only once that atomic claim itself
  // succeeds) — an admin cancelling a customer's first order
  // (defective item, etc.) shouldn't permanently burn it.
  if (order.firstOrderCouponApplied) {
    await User.updateOne(
      { _id: order.user },
      { $set: { firstOrderCouponUsed: false } },
      { session },
    );
  }

  // ...and claw back the referral bonus if THIS order is the one
  // that triggered it (order.referralBonusPaid, set only once that
  // payout itself succeeds — see updateOrderStatus's Delivered branch).
  // Without this, cancelling or returning a referred customer's
  // first order kept both sides' referral points permanently, with
  // no signup/order left to justify them — repeatable by creating a
  // new account with someone else's referral code, placing a cheap
  // order, getting it marked Delivered, then cancelling/returning
  // it. Also releases referralRewarded so a genuinely-delivered
  // later order can still earn the bonus once, for real.
  await reverseReferralBonus({ order, session });

  return restocked;
};

// ============================
// Create New Order
// ============================

export const createOrder = async (req, res) => {
  try {
    const {
      orderItems,
      shippingAddress,
      paymentMethod,
      couponCode,
      redeemPoints,
      clientRequestId,
    } = req.body;

    if (!orderItems || orderItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No order items",
      });
    }

    // Checkout.jsx always sends a crypto.randomUUID() string (36
    // chars) — anything else is either an old client that never sent
    // one, or a crafted value. `if (clientRequestId)` alone only checks
    // truthiness, and an object here (e.g. {"$gt": ""}) would otherwise
    // flow straight into the Mongo queries below as a query operator
    // instead of a literal value to match — the same NoSQL-injection
    // path CodeQL already flagged once in posController.js. Treating
    // anything non-string-or-oversized as "no id sent" is safe: it just
    // falls back to the createOrder path's normal (non-retry) behavior.
    const safeClientRequestId =
      typeof clientRequestId === "string" && clientRequestId.length <= 100
        ? clientRequestId
        : null;

    // A retry of a checkout that already succeeded (network auto-retry,
    // a double-tap on slow mobile data) — Checkout.jsx resends the same
    // clientRequestId unchanged on any retry, so if an order with it
    // already exists, this is that exact same checkout attempt landing
    // twice, not a new one. Handing back the original instead of
    // re-running verification/stock/points is both cheaper and what
    // stops a second, fully-valid order from being created.
    if (safeClientRequestId) {
      const existingOrder = await Order.findOne({
        user: req.user._id,
        clientRequestId: safeClientRequestId,
      });

      if (existingOrder) {
        // Handing back an unpaid order also hands back its Razorpay order
        // id, i.e. a way to pay. Never for a cancelled one (it stays
        // cancelled — the customer starts a new order), and for a live one
        // only while its PIN is still eligible (an order created before
        // the UP-only gate may not be). Paid orders are returned as before.
        if (!existingOrder.isPaid && existingOrder.orderStatus === "Cancelled") {
          return res.status(409).json({
            success: false,
            code: "ORDER_CANCELLED",
            message: "This order was cancelled. Please refresh the page and place a new order.",
            messageHi: "यह ऑर्डर रद्द हो चुका है। कृपया पेज रिफ्रेश करके नया ऑर्डर दें।",
          });
        }

        if (!existingOrder.isPaid) {
          const existingDelivery = await checkDeliveryEligibility(existingOrder.shippingAddress?.pincode);
          if (!existingDelivery.eligible) return sendDeliveryUnavailable(res, existingDelivery);
        }

        return res.status(200).json(buildOrderResponse(existingOrder));
      }
    }

    // Website orders only for eligible delivery PINs (UP-only while the
    // business isn't GST-registered) — checked before any stock, coupon,
    // points or Razorpay side effect. The PIN's state from India Post
    // decides, never the state typed into the address.
    const delivery = await checkDeliveryEligibility(shippingAddress?.pincode);

    if (!delivery.eligible) {
      return sendDeliveryUnavailable(res, delivery);
    }

    const verifyResult = await verifyOrderItems(orderItems);

    if (!verifyResult.success) {
      return res.status(400).json({
        success: false,
        message: verifyResult.message,
      });
    }

    // From here on, only ever use verifiedItems — req.body's orderItems
    // may carry a tampered price/quantity and must not be used for
    // anything that affects money or inventory.
    const verifiedItems = verifyResult.items;

    // Bulky/oversized products (Product.localDeliveryOnly) can't ship
    // outside the nearby fast-delivery zone — the product page warns
    // about this, but that's a client-side hint only, so it's enforced
    // here too rather than trusting a customer never bypasses it via a
    // direct API call.
    if (verifiedItems.some((item) => item.localDeliveryOnly)) {
      const deliveryCheck = await resolveFastDelivery(shippingAddress?.pincode);

      if (!deliveryCheck.fastDelivery) {
        return res.status(400).json({
          success: false,
          message:
            "One or more items in your cart can't be delivered to this address. Please remove them or choose a different delivery address.",
        });
      }
    }

    const subtotal = verifiedItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );

    // 5 independent reads — none depends on another's result, so this
    // collapses what was up to 5 sequential round trips (every checkout,
    // the single hottest money-handling path in the app, on a Render
    // free-tier box talking to Atlas where each round trip has real
    // latency) into 1. The two conditional ones (coupon, currentUser)
    // resolve to null when their trigger isn't present, same as the old
    // code simply never running them.
    const [settingsDoc, bundleResult, loyaltySettings, coupon, spendablePoints] =
      await Promise.all([
        SiteSettings.findOne(),
        calculateBundleDiscount(verifiedItems),
        getLoyaltySettings(),
        couponCode
          ? Coupon.findOne({
              code: couponCode.trim().toUpperCase(),
              isActive: true,
            })
          : Promise.resolve(null),
        // Available, unexpired points only — pending points were never
        // in the balance, and a batch past its expiry doesn't count even
        // before the expiry job has processed it.
        redeemPoints && Number(redeemPoints) > 0
          ? getSpendablePoints(req.user._id)
          : Promise.resolve(0),
      ]);

    const settings = settingsDoc || {};
    const deliveryFee = calculateDeliveryFee(subtotal, settings);
    // Pass-through COD handling fee — never applied to Razorpay orders.
    const codCharge =
      paymentMethod === "COD" ? (settings.codCharge ?? 50) : 0;

    let discountAmount = 0;
    let appliedCouponCode = null;
    let appliedFirstOrderCoupon = false;

    if (coupon) {
      const eligible = coupon.firstOrderOnly
        ? await isEligibleForFirstOrderCoupon(req.user._id)
        : true;

      if (eligible) {
        discountAmount = calculateDiscount(coupon, subtotal);
        appliedCouponCode = coupon.code;
        appliedFirstOrderCoupon = coupon.firstOrderOnly;
      }
    }

    // Coupon, bundle, and points discounts used to each be capped
    // independently against the same original `subtotal` -- calculateDiscount
    // caps a coupon at the full subtotal, calculateBundleDiscount caps bundle
    // separately at its own eligible-category subtotal, and points were
    // capped at maxRedeemPercent of the ORIGINAL subtotal too. None of the
    // three was aware of the others, so legitimately combining all three
    // (no tampering needed) could discount well past 100% of the order's
    // real value -- e.g. a 30% coupon + a 40% bundle rule + a 50%-of-subtotal
    // points redemption on the same ~order could sum past the subtotal
    // entirely, and the final Math.max(...,0) floor silently absorbed the
    // rest as a free order (deep bug sweep, 2026-10-20). Clamping each
    // discount against what's actually still owed after the ones already
    // applied (rather than the pristine subtotal) means the three can never
    // collectively exceed the subtotal, without changing how any single
    // discount is itself calculated.
    let remainingAfterDiscounts = subtotal;

    discountAmount = Math.min(discountAmount, remainingAfterDiscounts);
    remainingAfterDiscounts -= discountAmount;

    const bundleDiscountAmount = Math.min(
      bundleResult.discountAmount,
      remainingAfterDiscounts,
    );
    remainingAfterDiscounts -= bundleDiscountAmount;

    // Loyalty points redemption — no minimum (from 1 point), capped to
    // what the user can actually spend and to maxRedeemPercent (10%) of
    // the merchandise left after the coupon/bundle discounts above, so it
    // can never take the order below zero. Delivery and COD charges are
    // never part of that base.
    let pointsRedeemed = 0;
    let pointsDiscount = 0;

    if (redeemPoints && Number(redeemPoints) > 0) {
      const requestedPoints = Math.floor(Number(redeemPoints));
      const allowed = maxRedeemablePoints(
        remainingAfterDiscounts,
        spendablePoints,
        loyaltySettings,
      );

      pointsRedeemed = Math.min(requestedPoints, allowed);
      pointsDiscount = pointsRedeemed * loyaltySettings.redeemValue;
    }

    const totalPrice = Math.max(
      subtotal +
        deliveryFee +
        codCharge -
        discountAmount -
        bundleDiscountAmount -
        pointsDiscount,
      0,
    );

    const stockResult = await reserveStock(verifiedItems);

    if (!stockResult.success) {
      return res.status(400).json({
        success: false,
        message: `Sorry, "${stockResult.failedItemName}" doesn't have enough stock available.`,
      });
    }

    let order;

    try {
      order = await Order.create({
        user: req.user._id,
        // The window saved is the one in force now (the same rule
        // createReturnRequest applies), so later edits to the product or
        // to the site default don't change what was sold (OR-02).
        orderItems: verifiedItems.map(({ productReturnPeriodDays, ...item }) => ({
          ...item,
          returnPeriodDays:
            productReturnPeriodDays || settings.defaultReturnPeriodDays || 7,
        })),
        shippingAddress,
        paymentMethod,
        totalPrice,
        deliveryFee,
        codCharge,
        couponCode: appliedCouponCode,
        discountAmount,
        bundleDiscountAmount,
        bundleDiscountPercent: bundleResult.discountPercent || 0,
        bundleDiscountCategories: bundleResult.categoryNames || [],
        pointsRedeemed,
        pointsDiscount,
        clientRequestId: safeClientRequestId,
        statusHistory: [{ status: "Pending", changedAt: new Date() }],
      });
    } catch (orderError) {
      await restoreStock(verifiedItems);

      // Two truly concurrent submissions of the same checkout (the
      // fast-path lookup above only catches a retry that arrives after
      // the first one already finished) can both get past every other
      // check and both reach here — the unique index on
      // {user, clientRequestId} is what actually decides a winner. The
      // loser already reserved stock for nothing (restored above); hand
      // back whichever order won instead of a generic 500.
      if (orderError.code === 11000 && safeClientRequestId) {
        const winningOrder = await Order.findOne({
          user: req.user._id,
          clientRequestId: safeClientRequestId,
        });

        if (winningOrder) {
          return res.status(200).json(buildOrderResponse(winningOrder));
        }
      }

      throw orderError;
    }

    // Cost snapshot for profit reporting -- a separate admin-only
    // collection (see OrderCost.js for why it is not on the Order). A
    // failure here must never fail or roll back a real customer order;
    // a missing record is detectable later and can be backfilled.
    try {
      await OrderCost.create({
        order: order._id,
        items: verifiedItems.map((item) => ({
          product: item.product,
          size: item.size,
          quantity: item.quantity,
          unitPurchasePrice: item.unitPurchasePrice,
          unitMiscExpenses: item.unitMiscExpenses,
        })),
      });
    } catch (costError) {
      console.error("Order cost snapshot failed for order", order._id, costError);
    }

    // Tracks whether points were actually deducted below (not just
    // requested) — cancelAndReject uses this to know whether a refund
    // is owed, since it's also called from the points-race branch
    // itself, where nothing was ever deducted in the first place.
    let pointsActuallyDeducted = false;

    // Shared by every "this order was already created with a discount
    // baked into totalPrice, but the thing backing that discount lost
    // an atomic race after the fact" case below — cancels the order
    // through the same path a real cancellation uses: restoreStock,
    // a points refund if points were actually taken, and releasing
    // User.firstOrderCouponUsed if this order is the one that claimed
    // it (order.firstOrderCouponApplied, set only once that claim
    // itself succeeds below — never blindly, since resetting a flag
    // this order never actually claimed could hand the coupon back to
    // whichever other order legitimately holds it).
    const cancelAndReject = async (message, statusCode = 400, reason = "other") => {
      order.orderStatus = "Cancelled";
      order.statusHistory.push({ status: "Cancelled", changedAt: new Date() });
      order.cancelledAt = new Date();
      order.cancellationReason = reason;
      order.cancelledBy = "system";
      await order.save();

      await restoreStock(verifiedItems);

      if (pointsActuallyDeducted) {
        await refundRedeemedPoints({ order });
      }

      if (order.firstOrderCouponApplied) {
        await User.updateOne(
          { _id: req.user._id },
          { $set: { firstOrderCouponUsed: false } },
        );
      }

      return res.status(statusCode).json({ success: false, message });
    };

    if (pointsRedeemed > 0) {
      const pointsResult = await applyLoyaltyPointsChange({
        userId: req.user._id,
        type: "redeemed",
        source: "order",
        points: -pointsRedeemed,
        key: `redeem:order:${order._id}`,
        order: order._id,
        description: `Redeemed on order ${order._id}`,
      });

      // null means the spendable balance no longer covers pointsRedeemed
      // — e.g. two tabs/requests redeeming near-simultaneously, or a batch
      // expiring in between; the deduction is all-or-nothing.
      if (!pointsResult) {
        return cancelAndReject(
          "Your loyalty points balance changed — please review your order and try again.",
        );
      }

      pointsActuallyDeducted = true;
    }

    // Same race, for a first-order-only coupon: the eligibility check
    // above (isEligibleForFirstOrderCoupon) only reads how many prior
    // orders exist, so two concurrent checkouts from the same
    // brand-new user could both pass it and both get the discount.
    // User.firstOrderCouponUsed is claimed atomically here — whichever
    // request wins the race sets it from false to true; the other gets
    // null back and must not keep a discount it was never actually
    // the first to redeem.
    if (appliedFirstOrderCoupon) {
      const couponClaim = await User.findOneAndUpdate(
        { _id: req.user._id, firstOrderCouponUsed: { $ne: true } },
        { $set: { firstOrderCouponUsed: true } },
      );

      if (!couponClaim) {
        return cancelAndReject(
          "This coupon has already been used on another order — please review your order and try again.",
        );
      }

      order.firstOrderCouponApplied = true;
      await order.save();
    }

    await CartSnapshot.deleteOne({ user: req.user._id });

    // Razorpay order is created from the same server-computed totalPrice
    // used above — never trust a client-supplied amount for payment.
    let razorpayOrder = null;

    if (paymentMethod === "Razorpay") {
      try {
        razorpayOrder = await getRazorpay().orders.create({
          amount: Math.round(totalPrice * 100), // paise
          currency: "INR",
          receipt: order._id.toString(),
        });

        order.razorpayOrderId = razorpayOrder.id;
        await order.save();
      } catch (razorpayError) {
        console.error("Razorpay Order Create Error:", razorpayError);

        // Stock, any redeemed points, and a claimed first-order coupon
        // were all already committed above before this Razorpay API
        // call — a transient Razorpay failure here must not leave them
        // stranded against an order that can never be paid. Reuses the
        // exact same rollback cancelAndReject already does for the
        // points/coupon race cases, rather than leaving a phantom
        // "Pending" order with no razorpayOrderId.
        return cancelAndReject(
          "Unable to initiate payment. Please try again.",
          500,
          "payment_init_failed",
        );
      }
    }

    // "Order placed" confirmation — distinct from the status-change emails
    // updateOrderStatus sends later (Processing/Shipped/Delivered/
    // Cancelled). Fires for every payment method, including a Razorpay
    // order not yet paid — this confirms the order was received, not that
    // payment succeeded. Never blocks the actual order response on failure.
    try {
      const isHindi = req.user.preferredLanguage === "hi";
      // Item NAMES stay English either way -- Product has no nameHi-
      // equivalent translation wired into order line items yet (that's
      // the separate product-spec-Hindi-fields item from this same
      // round's scope, not done here), only the surrounding email copy
      // is localized.
      const itemsListHtml = verifiedItems
        .map(
          (item) =>
            `<li>${escapeHtml(item.name)}${item.size ? ` (${isHindi ? "साइज़" : "Size"}: ${escapeHtml(item.size)})` : ""} × ${item.quantity} — ₹${item.price * item.quantity}</li>`,
        )
        .join("");
      // Optional seller/contact block; "" if unset or the read fails.
      const sellerBlockHtml = await loadSellerEmailBlock(isHindi);

      await sendEmail({
        meta: { type: "order_confirmation", userId: req.user._id, orderId: order._id },
        to: req.user.email,
        bcc: process.env.ADMIN_NOTIFICATION_EMAIL,
        subject: isHindi
          ? "आपका Mittal Collections ऑर्डर कन्फर्म हो गया है"
          : "Your Mittal Collections order is confirmed",
        html: isHindi
          ? `
          <p>नमस्ते ${escapeHtml(req.user.name || "")},</p>
          <p>आपके ऑर्डर के लिए धन्यवाद! यहां एक छोटा सारांश है:</p>
          <p>ऑर्डर आईडी: ${order._id}</p>
          <ul>
            ${itemsListHtml}
          </ul>
          <p><strong>कुल: ₹${totalPrice}</strong></p>
          <p>भुगतान का तरीका: ${paymentMethod}</p>
          <p><a href="${process.env.CLIENT_URL}/my-orders/${order._id}">अपना ऑर्डर देखें</a></p>
          ${sellerBlockHtml}
        `
          : `
          <p>Hi ${escapeHtml(req.user.name || "there")},</p>
          <p>Thanks for your order! Here's a quick summary:</p>
          <p>Order ID: ${order._id}</p>
          <ul>
            ${itemsListHtml}
          </ul>
          <p><strong>Total: ₹${totalPrice}</strong></p>
          <p>Payment method: ${paymentMethod}</p>
          <p><a href="${process.env.CLIENT_URL}/my-orders/${order._id}">View your order</a></p>
          ${sellerBlockHtml}
        `,
      });
    } catch (error) {
      console.error("Order Confirmation Email Error:", error);
    }

    res.status(201).json({
      success: true,
      order: toCustomerOrder(order),
      razorpayOrder: razorpayOrder
        ? {
            id: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
          }
        : null,
      razorpayKeyId: razorpayOrder ? process.env.RAZORPAY_KEY_ID : null,
    });
  } catch (error) {
    console.error("Create Order Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Resume Razorpay Payment
// ============================
// For an order whose payment stalled, failed, or was dismissed —
// re-opens the SAME Razorpay order created at checkout time (never a
// new one), so verifyRazorpayPayment's existing user+razorpayOrderId
// lookup keeps working unchanged. Stops working once the stale-order
// cron cancels the order (see cancelStaleRazorpayOrders).
export const resumeRazorpayPayment = async (req, res) => {
  try {
    const order = await Order.findOne({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (order.paymentMethod !== "Razorpay" || !order.razorpayOrderId) {
      return res.status(400).json({
        success: false,
        message: "This order isn't a Razorpay payment.",
      });
    }

    if (order.isPaid || order.orderStatus === "Cancelled") {
      return res.status(400).json({
        success: false,
        message: order.isPaid
          ? "This order has already been paid."
          : "This order has been cancelled — please place a new order.",
      });
    }

    // Razorpay's own view of the order and its payments decides, through
    // the same reconcileRazorpayOrder the pending-payment cron and Convert
    // to COD use. This used to reopen checkout unless the Razorpay order
    // was already "paid" -- so a customer whose earlier payment was
    // authorized but not yet captured (a slow bank or UPI) could pay a
    // second time -- and its self-heal marked the order paid without
    // checking what was actually captured (deep bug sweep, 2026-10-28).
    const check = await reconcileRazorpayOrder(order, getPendingPaymentConfig());

    // Payment actually succeeded on Razorpay's side but our own
    // verification step never ran (e.g. the browser closed right after
    // the bank redirect) — reopening the modal here would let the
    // customer pay a second time for the same order. This used to just
    // detect that and tell the customer to wait, throwing away proof
    // of payment it had already fetched -- the order stayed "Pending"/
    // unpaid until the pending-payment cron eventually caught it.
    // Self-heals immediately instead, through the same atomic
    // markOrderPaid every other payment path uses (two tabs hitting
    // "Pay Now" at once shouldn't both fire the notification below)
    // (deep bug sweep, 2026-10-20).
    if (check.verdict === "PAID") {
      const result = await markOrderPaid({
        orderId: order._id,
        razorpayOrderId: order.razorpayOrderId,
        paymentId: check.paymentId,
        source: "resume",
      });

      if (result.status === "paid") {
        notifyUser({
          userId: order.user,
          type: "order_status",
          title: "Payment confirmed",
          message: `We've confirmed your payment for order ${order._id} — it's now being processed.`,
          link: `/my-orders/${order._id}`,
        });
      }

      return res.status(400).json({
        success: false,
        message:
          "This order has already been paid — we've updated it, please refresh the page.",
      });
    }

    // Money was captured, but not the amount/currency this order asked
    // for: never marked paid here — an admin checks it, same as the cron.
    if (check.verdict === "MISMATCH") {
      await flagPaymentReview(order._id, "amount_mismatch");

      return res.status(409).json({
        success: false,
        message:
          "We've received a payment for this order that we need to check before confirming it — please don't pay again. We'll update you shortly.",
      });
    }

    if (check.verdict === "AUTHORIZED") {
      return res.status(409).json({
        success: false,
        message:
          "Your earlier payment for this order is still being confirmed by your bank — please don't pay again. Check back in a few minutes.",
      });
    }

    // Couldn't tell what Razorpay has (API error, odd response): fail
    // closed rather than risk a second charge.
    if (check.verdict === "INCONCLUSIVE") {
      console.error(`Resume Razorpay Payment Check Error (order ${order._id}):`, check.error);

      return res.status(502).json({
        success: false,
        message: "We couldn't check this order's payment status right now — please try again in a minute.",
      });
    }

    // Nothing taken yet — but payment only reopens for an order whose
    // delivery PIN is still eligible (one created before the UP-only gate
    // may not be). Checked after the reconcile above so a payment that did
    // go through is still recorded.
    const delivery = await checkDeliveryEligibility(order.shippingAddress?.pincode);

    if (!delivery.eligible) {
      return sendDeliveryUnavailable(res, delivery);
    }

    // UNPAID or IN_FLIGHT: nothing taken yet, so checkout can be retried
    // (an attempt still in flight isn't blocked — that would stop a
    // customer from retrying an abandoned attempt for half an hour).
    res.status(200).json({
      success: true,
      razorpayOrder: {
        id: check.razorpayOrder.id,
        amount: check.razorpayOrder.amount,
        currency: check.razorpayOrder.currency,
      },
      razorpayKeyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error("Resume Razorpay Payment Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Verify Razorpay Payment
// ============================

// The one pause verifyRazorpayPayment allows before rechecking an
// AUTHORIZED payment (tests shorten it).
const CAPTURE_RECHECK_DELAY_MS = 2500;
let captureRecheckDelayMs = CAPTURE_RECHECK_DELAY_MS;
export const __setCaptureRecheckDelayForTests = (ms = CAPTURE_RECHECK_DELAY_MS) => {
  captureRecheckDelayMs = ms;
};

export const verifyRazorpayPayment = async (req, res) => {
  try {
    const {
      orderId,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (
      !orderId ||
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature
    ) {
      return res.status(400).json({
        success: false,
        message: "Missing payment details",
      });
    }

    // Plain strings only — these go into database queries, and a JSON
    // object here (e.g. {"$ne": ""}) would otherwise act as a query
    // operator.
    if (
      typeof orderId !== "string" ||
      typeof razorpay_order_id !== "string" ||
      typeof razorpay_payment_id !== "string" ||
      typeof razorpay_signature !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment details",
      });
    }

    const order = await Order.findOne({
      _id: orderId,
      user: req.user._id,
      razorpayOrderId: razorpay_order_id,
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    // Constant-time compare, like the webhook's: a plain !== returns
    // early at the first differing character. The format check first
    // guarantees both buffers are the same 32 bytes timingSafeEqual
    // requires (it throws on a length mismatch).
    const signatureMatches =
      /^[0-9a-f]{64}$/i.test(razorpay_signature) &&
      crypto.timingSafeEqual(
        Buffer.from(razorpay_signature, "hex"),
        Buffer.from(expectedSignature, "hex"),
      );

    if (!signatureMatches) {
      return res.status(400).json({
        success: false,
        message: "Payment verification failed",
      });
    }

    // A valid signature only proves Razorpay's checkout reported success
    // for this order and payment id — not that the money was captured
    // (an authorized payment isn't, until Razorpay's capture settings say
    // so) or that it's for the right amount. So, unless the order is
    // already paid, Razorpay is asked first, through the same
    // reconcileRazorpayOrder the cron, Pay Now and Convert to COD use, and
    // only a captured payment for the right amount marks it paid. Anything
    // else leaves the order (and its reserved stock) as it is for the
    // webhook or the pending-payment cron to settle, and tells the
    // customer it's being confirmed — never that it failed, which would
    // invite a second payment (deep bug sweep, 2026-10-29).
    let paymentId = razorpay_payment_id;

    if (!order.isPaid) {
      let check = await reconcileRazorpayOrder(order, getPendingPaymentConfig());

      // Automatic capture usually lands moments after checkout's success
      // callback, so an AUTHORIZED answer gets exactly one more look after
      // a short pause before the customer is told it's pending — without
      // a live webhook, pending waits for the cron. One recheck, no loop.
      if (check.verdict === "AUTHORIZED") {
        await new Promise((resolve) => setTimeout(resolve, captureRecheckDelayMs));
        check = await reconcileRazorpayOrder(order, getPendingPaymentConfig());
      }

      if (check.verdict === "MISMATCH") {
        await flagPaymentReview(order._id, "amount_mismatch");
      }

      if (check.verdict !== "PAID") {
        if (check.verdict === "INCONCLUSIVE") {
          console.error(`Verify Razorpay Payment Check Error (order ${order._id}):`, check.error);
        }

        return res.status(202).json({
          success: false,
          pending: true,
          code: "PAYMENT_CONFIRMATION_PENDING",
          message:
            "Payment received — we're confirming it with your bank. Please don't pay again; your order will update shortly.",
        });
      }

      paymentId = check.paymentId;
    }

    // markOrderPaid records that atomically and, if the order had meanwhile
    // been cancelled (the pending-payment cron, possibly with its stock
    // already sold on) or switched to Cash on Delivery by an admin, flags
    // it for manual review and alerts the admin instead of reviving it.
    // Re-verifying an already-paid order is a harmless no-op — or, with a
    // different payment id, records a possible second charge for review.
    const result = await markOrderPaid({
      orderId: order._id,
      razorpayOrderId: razorpay_order_id,
      paymentId,
      source: "verify",
    });
    const paidOrder = result.order || order;
    const lateReason = paidOrder.paidAfterCancellation ? paidOrder.paymentReviewReason : null;

    res.status(200).json({
      success: true,
      message:
        lateReason === "paid_after_cod_conversion"
          ? "Payment received. This order had been switched to Cash on Delivery — please don't pay again on delivery; our team will confirm with you shortly."
          : lateReason
            ? "Payment received. This order was already cancelled — our team will confirm with you shortly."
            : "Payment verified successfully",
      // Lets the client fire a GA4 `purchase` event from the order's own
      // confirmed line items — needed specifically by the "Pay Now" resume
      // flow (razorpay.js), which has no live cart to build one from.
      order: toCustomerOrder(paidOrder),
    });
  } catch (error) {
    console.error("Verify Razorpay Payment Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Get Logged In User Orders
// ============================

export const getMyOrders = async (req, res) => {
  try {
    const orders = await Order.find({
      user: req.user._id,
    })
      .populate("orderItems.product", "isReturnable returnPeriodDays")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      orders: (await attachReturnEligibility(orders)).map(toCustomerOrder),
    });
  } catch (error) {
    console.error("Get Orders Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Get All Orders (Admin)
// ============================

export const getAllOrders = async (req, res) => {
  try {
    const sortOrder = req.query.sortOrder === "asc" ? 1 : -1;

    // Safety ceiling, not real pagination — this endpoint has always
    // returned every order at once (the admin UI does its own client-
    // side search/filter over the full list), which is fine while the
    // order count is small. 2000 is far above anything this site has
    // today; it exists so the collection can't grow completely unbounded
    // into this response. Revisit with real page/limit params (matching
    // productController.js's pattern) once order volume actually
    // approaches this.
    const orders = await Order.find()
      .populate("user", "name email mobile")
      .sort({ createdAt: sortOrder })
      .limit(2000);

    // Dispatch warning for the admin list, from the PIN cache only (one
    // query, no India Post calls). A PIN not in the cache is "unverified"
    // — the typed address state is never taken as proof. Display only:
    // updateOrderStatus is what actually blocks dispatch.
    const deliveryByPin = await checkCachedEligibilityBatch(
      orders.map((order) => order.shippingAddress?.pincode || ""),
    );

    res.status(200).json({
      success: true,
      orders: orders.map((order) => ({
        ...order.toJSON(),
        deliveryCheck: deliveryByPin.get(String(order.shippingAddress?.pincode || "").trim()) || {
          eligible: false,
          state: null,
          reason: "invalid",
        },
      })),
    });
  } catch (error) {
    console.error("Get All Orders Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Get Single Order
// ============================

export const getOrderById = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate("user", "name email mobile")
      .populate("orderItems.product", "isReturnable returnPeriodDays");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // Security check: sirf order ka owner ya "orders"-permitted admin hi
    // ise dekh sake. req.user.role === "admin" alone isn't enough — a
    // restricted staff account without the "orders" permission is
    // already blocked from the order LIST (see orderRoutes.js's `perm`
    // on GET "/"); checking only role here let that same account view
    // any individual order just by guessing/enumerating its ID.
    const isOwner = order.user._id.toString() === req.user._id.toString();
    const isAdmin = hasAdminPermission(req.user, "orders");

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Access denied. This is not your order.",
      });
    }

    const decorated = await attachReturnEligibility(order);

    res.status(200).json({
      success: true,
      // Admin bookkeeping only for an admin; the owner gets their order
      // without it (see INTERNAL_ORDER_FIELDS).
      order: isAdmin ? decorated : toCustomerOrder(decorated),
      // What the customer can still do with "Did you receive it safely?"
      // — worked out here so the page never repeats the 30-day date math.
      deliveryFeedbackInfo: getDeliveryFeedbackInfo(order),
    });
  } catch (error) {
    console.error("Get Order Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Mark Order Seen (Admin)
// ============================

export const markOrderSeen = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    order.isSeenByAdmin = true;

    await order.save();

    res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Mark Order Seen Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// Non-terminal statuses have a real progression — Pending < Processing <
// Shipped < Delivered. A transition is only valid if it either moves
// forward through that order (skipping ahead is fine, e.g. Pending
// straight to Delivered for a quick local order) or moves to Cancelled
// from any of them (the supported return/cancellation flow). Cancelled
// itself is terminal — nothing moves out of it.
//
// UAT found a live exploit chain that relied on both of these being
// unenforced: Cancelled -> Delivered (an illegal "un-cancel" that
// re-credits loyalty points without ever re-reserving stock) -> Pending
// (a backward jump) -> Cancelled again -> restoreStock fires a second
// time for stock that was never re-reserved, permanently inflating the
// product's stock count by the order quantity.
const ORDER_STATUS_RANK = { Pending: 0, Processing: 1, Shipped: 2, Delivered: 3 };

// Statuses that put an order into fulfilment (see the payment lock in
// updateOrderStatus).
const FULFILMENT_STATUSES = ["Processing", "Shipped", "Delivered"];
const PAYMENT_NOT_RECEIVED_MESSAGE =
  "Online payment not received — this Razorpay order isn't paid (or the payment isn't captured yet), so it can't be processed or dispatched.";

const isValidStatusTransition = (from, to) => {
  if (from === "Cancelled") return false;
  if (to === "Cancelled") return true;
  if (!(from in ORDER_STATUS_RANK) || !(to in ORDER_STATUS_RANK)) return false;

  // >= (not just >) so re-applying the same status is a harmless no-op —
  // existing handlers (e.g. loyalty crediting) already guard against
  // double-processing an unchanged status.
  return ORDER_STATUS_RANK[to] >= ORDER_STATUS_RANK[from];
};

// ============================
// Update Order Status (Admin)
// ============================

// Doubles as the admin panel's confirm prompt (AdminOrders.jsx resends
// with confirmPaidCancellation: true once the admin agrees).
const sendPaidCancelConfirmRequired = (res, order) =>
  res.status(409).json({
    success: false,
    code: "PAID_CANCEL_CONFIRM_REQUIRED",
    message: `This order was paid online (₹${order.totalPrice}). Cancelling it will NOT refund the customer — issue the refund yourself in the Razorpay dashboard. It will stay on the payment review list until you mark the refund done. Cancel it anyway?`,
  });

export const updateOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;

    let order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (!order.isActive) {
      return res.status(400).json({
        success: false,
        message: "This order is deleted — restore it before changing its status",
      });
    }

    if (!isValidStatusTransition(order.orderStatus, status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot change status from "${order.orderStatus}" to "${status}".`,
      });
    }

    const originalStatus = order.orderStatus;
    const wasAlreadyCancelled = order.orderStatus === "Cancelled";
    const isFirstDelivery = status === "Delivered" && originalStatus !== "Delivered";

    // Payment lock (owner decisions D3-1..D3-5): an online order whose
    // Razorpay payment hasn't been captured (isPaid !== true -- an
    // authorized-but-uncaptured payment included) can't move into
    // fulfilment: Processing, Shipped or Delivered. No override. The one
    // exception is Shipped → Delivered, as in the delivery lock below: the
    // parcel has already left. COD is paid on delivery and is unaffected.
    const entersFulfilment =
      FULFILMENT_STATUSES.includes(status) &&
      status !== originalStatus &&
      !(status === "Delivered" && originalStatus === "Shipped");

    if (entersFulfilment && order.paymentMethod === "Razorpay" && order.isPaid !== true) {
      return res.status(400).json({
        success: false,
        code: "PAYMENT_NOT_RECEIVED",
        message: `${PAYMENT_NOT_RECEIVED_MESSAGE} It can't be moved to "${status}".`,
      });
    }

    // Final dispatch lock: this is the only place an order becomes
    // Shipped or Delivered, so an order whose delivery PIN isn't eligible
    // (or can't be verified) can't be dispatched even if an earlier check
    // was bypassed. Pending/Processing → Delivered is checked too (the
    // transition rule allows skipping ahead). The one exception is
    // Shipped → Delivered: the parcel has already left, so that records
    // reality — any open delivery_restricted review stays open.
    const isDispatching =
      (status === "Shipped" || status === "Delivered") &&
      status !== originalStatus &&
      !(status === "Delivered" && originalStatus === "Shipped");

    if (isDispatching) {
      const delivery = await checkDeliveryEligibility(order.shippingAddress?.pincode);

      if (!delivery.eligible) {
        return res.status(400).json({
          success: false,
          code: "DELIVERY_RESTRICTED",
          reason: delivery.reason,
          message:
            delivery.reason === "unverified"
              ? "Delivery PIN couldn't be verified right now — do not dispatch. Try again shortly."
              : `Delivery restricted — this order's PIN (${delivery.pincode || "invalid"}${delivery.state ? `, ${delivery.state}` : ""}) is outside the allowed delivery area. Do not dispatch; hold it for refund/CA review.`,
        });
      }
    }

    const setFields = { orderStatus: status };

    // Points earned on delivery are pending, not credited: they become
    // spendable only once every item's return window has closed with no
    // return still open (creditDueOrderPoints, run by the loyalty cron).
    // Re-saving an already-Delivered order changes none of this — it used
    // to restart deliveredAt, quietly extending the return window.
    if (isFirstDelivery) {
      const deliveredAt = new Date();
      const loyaltySettings = await getLoyaltySettings();
      const earnBase = eligibleEarnBase(order);

      setFields.deliveredAt = deliveredAt;
      setFields.loyaltyEarnBase = earnBase;
      setFields.pointsEarned = pointsEarnedFor(earnBase, loyaltySettings.earnRate);
      setFields.pointsAvailableAt = await pointsAvailableAtFor(order, deliveredAt);
    }

    // Atomic claim, same mechanism this function already uses a few lines
    // down for referralRewarded (see that comment for the fuller
    // explanation) — but until now only applied to the referral payout,
    // not to the status transition itself. Order has no
    // optimisticConcurrency (unlike Product; confirmed via
    // cancelStaleRazorpayOrders' own comment on the identical gap), so
    // the plain findById-then-save this replaced gave two admin requests
    // racing the same transition (double-click, two open tabs) no
    // protection: both would read the same pre-update order, both pass
    // the checks above, and both run the Cancelled branch's
    // restoreStock/loyalty-refund/clawback side effects twice, or both
    // credit Delivered's pointsEarned twice (deep bug sweep, 2026-10-13).
    // Scoping the filter to the order's status AT READ TIME means a
    // losing concurrent request's update simply matches nothing.
    //
    // A cancellation runs that claim and everything it gives back (stock,
    // points, coupon, referral bonus) in one transaction: either all of
    // it happens or none of it does, so a crash part-way can't leave a
    // Cancelled order with its stock still out.
    const isCancelling = status === "Cancelled" && !wasAlreadyCancelled;
    // Cancelled after it left the shop: everything else is given back now,
    // the stock only once the parcel is recorded as received.
    const stockWaitsForParcel = isCancelling && LEFT_SHOP_STATUSES.includes(originalStatus);
    let restocked = [];

    // A paid order (Razorpay money already taken) can still be cancelled —
    // out of stock, damaged — but only on purpose and never without a
    // trace: the admin has to confirm it explicitly, and the same
    // transaction opens a "paid_order_cancelled" payment review, the
    // refund-due record that stays open until an admin closes it with a
    // note on the refund they issued. Nothing is refunded automatically.
    const cancellingPaid = isCancelling && order.isPaid === true;
    if (cancellingPaid && req.body.confirmPaidCancellation !== true) {
      return sendPaidCancelConfirmRequired(res, order);
    }
    let reviewOpened = false;

    const claimOrder = async (session) => {
      reviewOpened = false;
      const claim = await Order.findOneAndUpdate(
        {
          _id: order._id,
          orderStatus: originalStatus,
          // ...and on the payment state that decision was made on: a
          // payment recorded since the read above (verify, webhook, cron)
          // makes this match nothing instead of cancelling a now-paid
          // order unconfirmed. One landing after this transaction's read
          // but before its write is a write conflict; the retry re-reads
          // it here. One landing after the commit is markOrderPaid's
          // paid_after_cancellation case.
          ...(isCancelling && { isPaid: cancellingPaid ? true : { $ne: true } }),
        },
        {
          $set: isCancelling
            ? {
                ...setFields,
                cancelledAt: new Date(),
                cancellationReason: "admin",
                cancelledBy: String(req.user._id),
                ...(stockWaitsForParcel && { stockReturnPending: true }),
              }
            : setFields,
          $push: { statusHistory: { status, changedAt: new Date() } },
        },
        { new: true, session },
      );

      if (claim && isCancelling) {
        restocked = await releaseOrderResources(claim, { session, restock: !stockWaitsForParcel });

        if (claim.isPaid) {
          // An already-open review keeps its own reason and alert; the
          // refund-due reason is recorded alongside it.
          const review = await Order.updateOne(
            { _id: claim._id, paymentReviewNeeded: { $ne: true } },
            {
              $set: {
                paymentReviewNeeded: true,
                paymentReviewReason: "paid_order_cancelled",
                paymentReviewFlaggedAt: new Date(),
                paymentReviewResolvedAt: null,
                paymentReviewResolvedBy: null,
                paymentReviewNote: null,
              },
              $unset: {
                paymentReviewOtherReasons: 1,
                "paymentNotices.reviewAlert": 1,
                "paymentNotices.reviewFollowUp": 1,
              },
            },
            { session },
          );
          reviewOpened = review.modifiedCount > 0;

          if (!reviewOpened) {
            await Order.updateOne(
              { _id: claim._id, paymentReviewNeeded: true, paymentReviewReason: { $ne: "paid_order_cancelled" } },
              { $addToSet: { paymentReviewOtherReasons: "paid_order_cancelled" } },
              { session },
            );
          }
        }
      }

      return claim;
    };

    let claimed;

    try {
      claimed = isCancelling ? await withOptionalTransaction(claimOrder) : await claimOrder(null);
    } catch (error) {
      if (!(error instanceof TransactionsUnavailableError)) throw error;

      return res.status(503).json({
        success: false,
        message: "Cancelling orders is temporarily unavailable — nothing was changed, please try again shortly.",
      });
    }

    if (!claimed) {
      // Paid since this request read it: same explicit confirmation as
      // any paid order, now that the payment is known.
      if (isCancelling && !cancellingPaid) {
        const fresh = await Order.findById(order._id).select("isPaid orderStatus totalPrice");
        if (fresh?.isPaid && fresh.orderStatus === originalStatus) {
          return sendPaidCancelConfirmRequired(res, fresh);
        }
      }

      return res.status(409).json({
        success: false,
        message: "This order's status was just changed elsewhere — refresh and try again.",
      });
    }

    order = claimed;

    if (isCancelling) {
      notifyRestocked(restocked);

      // After the commit, so a failed email can't undo the review; one
      // that fails is retried by the pending-payment cron's alert sweep.
      if (reviewOpened) {
        sendPaymentReviewAlert(order._id).catch((error) =>
          console.error(`Paid-order cancel review alert for order ${order._id} failed:`, error),
        );
      }
    } else if (isFirstDelivery && order.pointsEarned > 0) {
      // The referral bonus (for a referred customer's first kept order)
      // is paid by the same job, once this order's return window closes.
      notifyUser({
        userId: order.user,
        type: "loyalty_points",
        title: "Loyalty points on their way",
        message: `${order.pointsEarned} points from this order become available on ${order.pointsAvailableAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}, once the return window closes.`,
        link: "/loyalty-history",
      });
    }

    // Shipped/Delivered orders post their sale; a cancel voids it.
    await postSafely(syncOrder, order._id);

    sendOrderStatusNotification(order, status);

    res.status(200).json({
      success: true,
      message: "Order updated successfully",
      order,
    });
  } catch (error) {
    console.error("Update Order Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Parcel back / lost after a cancelled shipment (Admin)
// ============================

const STOCK_RETURN_OUTCOMES = ["received", "lost"];

// A line whose product (or size) no longer exists: the receive can't put
// that stock anywhere, so nothing is restocked and the parcel stays pending.
class StockReturnLineMissingError extends Error {
  constructor(item) {
    super(`"${item.name}"${item.size ? ` (${item.size})` : ""} no longer exists, so its stock can't be put back.`);
  }
}

// Settles an order cancelled after it left the shop (stockReturnPending):
// "received" puts back what is still out, once; "lost" closes it with no
// restock. The claim on stockReturnPending makes the two -- and repeats of
// either -- mutually exclusive, and it commits together with the restock:
// either both happen or neither does.
export const resolveStockReturn = async (req, res) => {
  try {
    const { outcome } = req.body;

    if (typeof outcome !== "string" || !STOCK_RETURN_OUTCOMES.includes(outcome)) {
      return res.status(400).json({
        success: false,
        message: 'Outcome must be "received" or "lost".',
      });
    }

    const order = await Order.findById(req.params.id).select("_id").lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    let restocked = [];

    const settle = async (session) => {
      restocked = [];
      const claim = await Order.findOneAndUpdate(
        { _id: order._id, orderStatus: "Cancelled", stockReturnPending: true },
        {
          $set: {
            stockReturnPending: false,
            stockReturnOutcome: outcome,
            stockReturnResolvedAt: new Date(),
            stockReturnResolvedBy: String(req.user._id),
          },
        },
        { new: true, session },
      );

      if (claim && outcome === "received") {
        for (const item of await itemsStillOut(claim, session)) {
          const product = await restockOne(item, session);
          if (!product) throw new StockReturnLineMissingError(item);
          if (cameBackInStock(product, item)) restocked.push(product);
        }
      }

      return claim;
    };

    let settled;

    try {
      settled = await withOptionalTransaction(settle);
    } catch (error) {
      if (error instanceof StockReturnLineMissingError) {
        return res.status(409).json({
          success: false,
          message: `${error.message} Nothing was changed — restore the product/size, or record the parcel as lost.`,
        });
      }
      if (!(error instanceof TransactionsUnavailableError)) throw error;

      return res.status(503).json({
        success: false,
        message: "Recording the parcel is temporarily unavailable — nothing was changed, please try again shortly.",
      });
    }

    if (!settled) {
      return res.status(400).json({
        success: false,
        message: "This order has no parcel return pending (never shipped, cancelled before this was tracked, or already recorded).",
      });
    }

    // Only after the commit: a rolled-back receive must not email anyone.
    notifyRestocked(restocked);

    res.status(200).json({
      success: true,
      message: outcome === "received" ? "Parcel recorded as received — stock put back." : "Parcel recorded as lost — no stock put back.",
      order: settled,
    });
  } catch (error) {
    console.error("Resolve Stock Return Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Restore Order (Admin)
// ============================

export const restoreOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    order.isActive = true;
    await order.save();
    await postSafely(syncOrder, order._id);

    res.json({
      success: true,
      message: "Order restored successfully",
      order,
    });
  } catch (error) {
    console.error("Restore Order Error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to restore order",
    });
  }
};

// ============================
// Delete Order (Admin)
// ============================

export const deleteOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (order.orderStatus !== "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "Only cancelled orders can be deleted",
      });
    }

    // Its parcel's fate isn't recorded yet: keep the order (and the record
    // of stock still to come back) until it is.
    if (order.stockReturnPending) {
      return res.status(400).json({
        success: false,
        message: "This order's parcel hasn't been recorded as received or lost yet — record it before deleting the order.",
      });
    }

    // The soft delete and the reversal of any review bonus still paid on
    // the order (normally already reversed by its cancellation) commit
    // together.
    await withOptionalTransaction(async (session) => {
      await Order.updateOne({ _id: order._id }, { $set: { isActive: false } }, { session });
      await reverseReviewBonusesForOrder({ order, reason: "Order deleted", session });
    });
    await postSafely(syncOrder, order._id);

    res.json({
      success: true,
      message: "Order deleted successfully",
    });
  } catch (error) {
    console.error("Delete Order Error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to delete order",
    });
  }
};

// ============================
// Permanently Delete Order (Admin)
// ============================

export const permanentlyDeleteOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (order.orderStatus !== "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "Only cancelled orders can be permanently deleted",
      });
    }

    if (order.stockReturnPending) {
      return res.status(400).json({
        success: false,
        message: "This order's parcel hasn't been recorded as received or lost yet — record it before permanently deleting the order.",
      });
    }

    if (order.isActive) {
      return res.status(400).json({
        success: false,
        message: "Delete this order first before removing it permanently",
      });
    }

    const [hasReturnRequests, hasTickets] = await Promise.all([
      ReturnRequest.exists({ order: order._id }),
      Ticket.exists({ order: order._id }),
    ]);

    if (hasReturnRequests || hasTickets) {
      return res.status(400).json({
        success: false,
        message:
          "This order has a linked return request or support ticket and cannot be permanently deleted",
      });
    }

    await order.deleteOne();
    await postSafely(syncOrder, order._id);

    res.json({
      success: true,
      message: "Order permanently deleted",
    });
  } catch (error) {
    console.error("Permanently Delete Order Error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to permanently delete order",
    });
  }
};

// ============================
// Send Review Collection Emails (Day 1 feedback, Day 8 request, Day 14 reminder)
// Called by an external scheduler (not a logged-in admin session),
// protected by a shared secret rather than JWT auth — same pattern as
// cartController.js's sendAbandonedCartReminders. The URL keeps its old
// name so the existing cron-job.org job needs no change.
// ?dryRun=1 reports who would be emailed (masked order ids) and writes
// nothing: no email, no claim, no sent flag, no opt-out token.
// ============================

// Fails safe: a dry-run flag in any spelling (dryRun, dryrun, dry_run,
// dryRun[]) with any value except "0"/"false" — even a repeated param,
// which arrives as an array — means dry run, in the query or the body. A
// mistyped flag must never turn a preview into real emails.
const isDryRunRequest = (req) => {
  const sources = [req.query || {}, req.body && typeof req.body === "object" ? req.body : {}];

  return sources.some((source) =>
    Object.entries(source).some(([key, value]) => {
      if (!/^dry[_-]?run(\[\])?$/i.test(key)) return false;
      return !(value === "0" || value === "false" || value === false || value === 0);
    }),
  );
};

export const sendReviewRequestEmails = async (req, res) => {
  try {
    const dryRun = isDryRunRequest(req);
    const report = await runReviewEmails({ dryRun });
    const { request } = report;

    res.status(200).json({
      success: true,
      message: dryRun
        ? "Dry run — nothing was sent or saved"
        : `Sent ${report.feedback.sent} feedback, ${request.sent} review request and ${report.reminder.sent} reminder emails`,
      ...report,
      // Day-8 figures under their original names, for anything still
      // reading the old response shape.
      sent: request.sent,
      total: request.candidates,
      skippedNoEligibleItems: request.skipped.no_eligible_items || 0,
    });
  } catch (error) {
    console.error("Send Review Request Emails Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Pending Razorpay Payments: reminders, auto-cancel, late-payment checks
// ============================
// Called by cron-job.org (CRON_SECRET, not JWT) — every few minutes. A
// Razorpay order reserves stock (and any redeemed points / first-order
// coupon) the moment it's created, before payment succeeds. Each run:
//
//   1. Unpaid Razorpay orders with something due: asks Razorpay first,
//      then sends reminder #1 / reminder #2 or auto-cancels, using the
//      timings in config/pendingPayment.js. A payment that is captured is
//      recorded; one that is authorized, still in flight, or can't be
//      confirmed is never cancelled — it is rechecked with backoff and
//      handed to an admin (paymentReviewNeeded) once the deadline passes.
//   2. Orders the cron or an admin cancelled, and orders an admin switched to COD,
//      are rechecked for a few days for money that arrives late.
//   3. Messages whose send failed earlier are retried.
//
// Everything is driven by due times stored on the order, so a missed or
// late run (Render cold start, downtime) simply catches up on the next
// one, and every action is claimed atomically, so overlapping runs can't
// send twice or cancel twice. The handler keeps its old name and URL
// (/cancel-stale-razorpay) so the existing cron-job.org job keeps working.

const MINUTE = 60 * 1000;
const minutesFromNow = (minutes) => new Date(Date.now() + minutes * MINUTE);

// Razorpay's view of an order, reduced to one decision:
//   PAID         a captured payment for the right amount
//   MISMATCH     captured, but the amount/currency doesn't match
//   AUTHORIZED   money blocked, not captured (we never capture it)
//   IN_FLIGHT    a payment attempt started recently and may still succeed
//   UNPAID       nothing paid and nothing pending
//   INCONCLUSIVE couldn't tell (API error, timeout, odd response)
const reconcileRazorpayOrder = async (order, { inFlightGraceMinutes }) => {
  if (!order.razorpayOrderId) {
    return { verdict: "INCONCLUSIVE", error: "order has no razorpayOrderId" };
  }

  let razorpayOrder;
  let payments;

  try {
    razorpayOrder = await getRazorpay().orders.fetch(order.razorpayOrderId);
    ({ items: payments } = await getRazorpay().orders.fetchPayments(order.razorpayOrderId));
  } catch (error) {
    return { verdict: "INCONCLUSIVE", error: error?.message || String(error) };
  }

  if (!razorpayOrder || !Array.isArray(payments)) {
    return { verdict: "INCONCLUSIVE", error: "unexpected Razorpay response" };
  }

  const captured = payments.find((p) => p.status === "captured");

  if (captured) {
    // razorpayOrder.amount is what createOrder asked Razorpay to collect;
    // while the order is still a Razorpay order it must also equal our
    // own total (a COD-converted order's total has since changed).
    const matches =
      captured.amount === razorpayOrder.amount &&
      captured.currency === "INR" &&
      (order.paymentMethod !== "Razorpay" ||
        razorpayOrder.amount === Math.round(order.totalPrice * 100));

    return matches
      ? { verdict: "PAID", paymentId: captured.id }
      : { verdict: "MISMATCH", paymentId: captured.id };
  }

  // "paid" with no captured payment in the list shouldn't happen — don't
  // guess either way.
  if (razorpayOrder.status === "paid") {
    return { verdict: "INCONCLUSIVE", error: "order paid but no captured payment listed" };
  }

  if (payments.some((p) => p.status === "authorized")) return { verdict: "AUTHORIZED" };

  const graceStart = Date.now() - inFlightGraceMinutes * MINUTE;
  const inFlight = payments.some(
    (p) => p.status === "created" && (!p.created_at || p.created_at * 1000 > graceStart),
  );

  // razorpayOrder: what resumeRazorpayPayment reopens checkout with.
  return { verdict: inFlight ? "IN_FLIGHT" : "UNPAID", razorpayOrder };
};

// Answers that mean money may already have been taken — convertOrderToCod
// refuses on these (and on IN_FLIGHT / INCONCLUSIVE).
const PAYMENT_TAKEN_VERDICTS = ["PAID", "MISMATCH", "AUTHORIZED"];

const notifyPaymentNotice = (order, title) =>
  notifyUser({
    userId: order.user,
    type: "order_status",
    title,
    message: `Order ID: ${order._id}`,
    link: `/my-orders/${order._id}`,
  });

const logPending = (order, action, extra = "") =>
  console.log(`[pending-payment] order=${order._id} action=${action}${extra ? ` ${extra}` : ""}`);

// Auto-cancel for non-payment: status claim + stock / points / coupon
// release in one transaction (see releaseOrderResources), then the
// customer's cancellation message.
const cancelForPaymentTimeout = async (order) => {
  let restocked = [];

  const cancelled = await withOptionalTransaction(async (session) => {
    const claim = await Order.findOneAndUpdate(
      {
        _id: order._id,
        orderStatus: "Pending",
        paymentMethod: "Razorpay",
        isPaid: { $ne: true },
        paymentReviewNeeded: { $ne: true },
      },
      {
        $set: {
          orderStatus: "Cancelled",
          cancelledAt: new Date(),
          cancellationReason: "payment_timeout",
          cancelledBy: "system",
          nextPaymentCheckAt: null,
        },
        $push: { statusHistory: { status: "Cancelled", changedAt: new Date() } },
      },
      { new: true, session },
    );

    if (!claim) return null;

    restocked = await releaseOrderResources(claim, {
      session,
      refundDescription: `Refund for unpaid Razorpay order ${claim._id}`,
    });

    return claim;
  });

  if (!cancelled) return null;

  notifyRestocked(restocked);
  await postSafely(syncOrder, cancelled._id);

  return cancelled;
};

const sendTimeoutCancelNotice = (orderId) =>
  sendPaymentNotice({
    orderId,
    notice: "timeoutCancel",
    filter: { orderStatus: "Cancelled", cancellationReason: "payment_timeout" },
    notify: notifyPaymentNotice,
  });

const processDueOrder = async (order, cfg, counters, canCancel) => {
  const now = Date.now();
  const ageMinutes = (now - new Date(order.createdAt).getTime()) / MINUTE;
  const cancelAt = new Date(new Date(order.createdAt).getTime() + cfg.autoCancelMinutes * MINUTE);
  const pastDeadline = ageMinutes >= cfg.autoCancelMinutes;

  const result = await reconcileRazorpayOrder(order, cfg);

  if (result.verdict === "INCONCLUSIVE") {
    const failures = (order.paymentCheckFailures || 0) + 1;

    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          paymentCheckFailures: failures,
          lastPaymentCheckError: String(result.error).slice(0, 300),
          nextPaymentCheckAt: minutesFromNow(Math.min(60, 5 * 2 ** (failures - 1))),
        },
      },
    );

    counters.skippedInconclusive += 1;
    logPending(order, "inconclusive", `failures=${failures} error="${result.error}"`);

    if (pastDeadline && failures >= cfg.checkMaxFailures) {
      if (await flagPaymentReview(order._id, "check_inconclusive")) counters.flaggedReview += 1;
    }

    return;
  }

  // Any conclusive answer resets the failure streak.
  const conclusive = { paymentCheckFailures: 0, lastPaymentCheckError: null };

  if (result.verdict === "PAID") {
    const paid = await markOrderPaid({
      orderId: order._id,
      razorpayOrderId: order.razorpayOrderId,
      paymentId: result.paymentId,
      source: "cron",
    });

    if (paid.status === "paid") {
      await Order.updateOne({ _id: order._id }, { $set: conclusive });
      counters.recovered += 1;
      logPending(order, "recovered-paid", `payment=${result.paymentId}`);
      if (!paid.order.paidAfterCancellation) notifyPaymentConfirmed(paid.order);
    }

    return;
  }

  if (result.verdict === "MISMATCH" || result.verdict === "AUTHORIZED") {
    await Order.updateOne(
      { _id: order._id },
      { $set: { ...conclusive, nextPaymentCheckAt: minutesFromNow(15) } },
    );
    logPending(order, result.verdict.toLowerCase());

    if (result.verdict === "MISMATCH" || pastDeadline) {
      const reason = result.verdict === "MISMATCH" ? "amount_mismatch" : "authorized_uncaptured";
      if (await flagPaymentReview(order._id, reason)) counters.flaggedReview += 1;
    }

    return;
  }

  if (result.verdict === "IN_FLIGHT") {
    await Order.updateOne({ _id: order._id }, { $set: { ...conclusive, nextPaymentCheckAt: minutesFromNow(5) } });
    counters.skippedInFlight += 1;
    logPending(order, "in-flight");
    return;
  }

  // UNPAID. A review opened for an authorized / inconclusive payment that
  // has since cleared (failed, refunded, expired) goes back to the normal
  // schedule — unless a delivery restriction or any other reason is still
  // on it, which only a person may close.
  if (order.paymentReviewNeeded) {
    const cleared = await Order.updateOne(
      {
        _id: order._id,
        paymentReviewNeeded: true,
        paymentReviewReason: { $ne: "delivery_restricted" },
        $or: [{ paymentReviewOtherReasons: { $exists: false } }, { paymentReviewOtherReasons: { $size: 0 } }],
      },
      {
        $set: {
          paymentReviewNeeded: false,
          paymentReviewResolvedAt: new Date(),
          paymentReviewResolvedBy: "system",
        },
      },
    );
    if (cleared.modifiedCount > 0) logPending(order, "review-cleared", `reason=${order.paymentReviewReason}`);
  }

  if (pastDeadline) {
    if (!canCancel) {
      // Never cancel without a transaction (see withOptionalTransaction):
      // stock / points / coupon must be released together with the status.
      await Order.updateOne({ _id: order._id }, { $set: { ...conclusive, nextPaymentCheckAt: minutesFromNow(15) } });
      counters.cancelSkippedNoTransactions += 1;
      logPending(order, "cancel-skipped", "reason=no-transaction-support");
      return;
    }

    const cancelled = await cancelForPaymentTimeout(order);

    if (cancelled) {
      await Order.updateOne(
        { _id: order._id },
        { $set: { ...conclusive, nextPaymentCheckAt: minutesFromNow(30) } },
      );
      counters.cancelled += 1;
      logPending(order, "auto-cancelled");
      if ((await sendTimeoutCancelNotice(order._id)) === "failed") counters.noticeFailures += 1;
    }

    return;
  }

  // Only the latest due stage is sent: after downtime an order first seen
  // at 4 hours gets reminder #2, not both.
  const unpaidFilter = {
    orderStatus: "Pending",
    paymentMethod: "Razorpay",
    isPaid: { $ne: true },
    paymentReviewNeeded: { $ne: true },
  };
  let noticeFailed = false;
  let leaseRetryAt = null;

  if (cfg.remindersEnabled) {
    const reminder2Due = ageMinutes >= cfg.reminder2Minutes;
    const notice = reminder2Due ? "reminder2" : "reminder1";
    const alreadySent =
      order.paymentNotices?.reminder2?.sentAt || (!reminder2Due && order.paymentNotices?.reminder1?.sentAt);

    if (!alreadySent) {
      const outcome = await sendPaymentNotice({
        orderId: order._id,
        notice,
        filter: unpaidFilter,
        expiresAt: cancelAt,
        notify: notifyPaymentNotice,
      });

      if (outcome === "sent") {
        counters[notice === "reminder1" ? "reminded1" : "reminded2"] += 1;
        logPending(order, notice);
      } else if (outcome === "failed") {
        counters.noticeFailures += 1;
        noticeFailed = true;
      } else if (outcome === "leased") {
        // Another run holds the claim — or crashed holding it. Look again
        // just after the lease runs out instead of jumping to the next
        // stage, so a crashed send isn't silently dropped.
        leaseRetryAt = new Date(Date.now() + NOTICE_LEASE_MS + MINUTE);
        logPending(order, `${notice}-leased`);
      }
    }
  }

  // Next look: the next stage's due time (or straight away if a send just
  // failed and should be retried).
  const nextStageAt =
    ageMinutes < cfg.reminder2Minutes
      ? new Date(new Date(order.createdAt).getTime() + cfg.reminder2Minutes * MINUTE)
      : cancelAt;

  await Order.updateOne(
    { _id: order._id },
    {
      $set: {
        ...conclusive,
        nextPaymentCheckAt: noticeFailed
          ? new Date()
          : new Date(Math.min(nextStageAt, cancelAt, leaseRetryAt ?? Infinity)),
      },
    },
  );
};

// A cancelled (or COD-converted) order whose Razorpay payment lands late:
// recorded and flagged for an admin, never revived automatically.
const recheckClosedOrder = async (order, cfg, counters) => {
  const result = await reconcileRazorpayOrder(order, cfg);

  if (result.verdict === "PAID") {
    const paid = await markOrderPaid({
      orderId: order._id,
      razorpayOrderId: order.razorpayOrderId,
      paymentId: result.paymentId,
      source: "cron",
    });

    if (paid.status === "paid") {
      counters.latePayments += 1;
      logPending(order, "late-payment", `payment=${result.paymentId}`);
    }
  } else if (result.verdict === "AUTHORIZED" || result.verdict === "MISMATCH") {
    const reason = result.verdict === "AUTHORIZED" ? "authorized_uncaptured" : "amount_mismatch";
    if (await flagPaymentReview(order._id, reason)) counters.flaggedReview += 1;
  }

  await Order.updateOne({ _id: order._id }, { $set: { nextPaymentCheckAt: minutesFromNow(30) } });
};

const dueNow = () => ({ $or: [{ nextPaymentCheckAt: null }, { nextPaymentCheckAt: { $lte: new Date() } }] });

export const cancelStaleRazorpayOrders = async (req, res) => {
  try {
    const cfg = getPendingPaymentConfig();
    const canCancel = await transactionsSupported();
    const counters = {
      cancelled: 0,
      recovered: 0,
      reminded1: 0,
      reminded2: 0,
      skippedInFlight: 0,
      skippedInconclusive: 0,
      flaggedReview: 0,
      latePayments: 0,
      noticeFailures: 0,
      noticesRetried: 0,
      cancelSkippedNoTransactions: 0,
      errors: 0,
    };

    // Each order in its own try/catch: one bad record must not stop the
    // rest of the batch.
    const eachSafely = async (orders, fn) => {
      for (const order of orders) {
        try {
          await fn(order);
        } catch (error) {
          counters.errors += 1;
          console.error(`[pending-payment] order=${order._id} error:`, error);
        }
      }
    };

    // 1. Unpaid Razorpay orders with something due. COD orders never match.
    const firstStageMinutes = Math.min(cfg.reminder1Minutes, cfg.autoCancelMinutes);
    const due = await Order.find({
      paymentMethod: "Razorpay",
      orderStatus: "Pending",
      isPaid: { $ne: true },
      createdAt: { $lte: new Date(Date.now() - firstStageMinutes * MINUTE) },
      ...dueNow(),
    })
      .sort({ createdAt: 1 })
      .limit(cfg.batchSize);

    await eachSafely(due, (order) => processDueOrder(order, cfg, counters, canCancel));

    // 2. Late money on orders the cron or an admin cancelled, or an admin
    // moved to COD. Only recorded and flagged — never revived, no stock change.
    const recheckSince = new Date(Date.now() - cfg.postCancelRecheckHours * 60 * MINUTE);
    const closed = await Order.find({
      isPaid: { $ne: true },
      razorpayOrderId: { $nin: ["", null] },
      $and: [
        {
          $or: [
            { cancellationReason: "payment_timeout", cancelledAt: { $gte: recheckSince } },
            // An admin can cancel an unpaid Razorpay order while a payment
            // is still on its way — same late-money risk.
            {
              cancellationReason: "admin",
              paymentMethod: "Razorpay",
              cancelledAt: { $gte: recheckSince },
            },
            { convertedToCodAt: { $gte: recheckSince } },
          ],
        },
        dueNow(),
      ],
    })
      .sort({ updatedAt: 1 })
      .limit(cfg.batchSize);

    await eachSafely(closed, (order) => recheckClosedOrder(order, cfg, counters));

    // 3. Retries: cancellation messages and admin review alerts whose send
    // failed or was interrupted, plus one follow-up after 24h unresolved.
    // Orders already handled above wait for the next run, so one failing
    // send isn't immediately retried in the same run (that would burn two
    // of its attempts in a single outage).
    const { reminderMaxAttempts } = cfg;
    const handledThisRun = [...due, ...closed].map((order) => order._id);
    const retryable = (path) => ({
      _id: { $nin: handledThisRun },
      [`paymentNotices.${path}.sentAt`]: null,
      [`paymentNotices.${path}.attempts`]: { $not: { $gte: reminderMaxAttempts } },
    });

    const pendingCancelNotices = await Order.find({
      cancellationReason: "payment_timeout",
      cancelledAt: { $gte: recheckSince },
      ...retryable("timeoutCancel"),
    })
      .select("_id")
      .limit(cfg.batchSize);

    await eachSafely(pendingCancelNotices, async (order) => {
      if ((await sendTimeoutCancelNotice(order._id)) === "sent") counters.noticesRetried += 1;
    });

    const pendingAlerts = await Order.find({ paymentReviewNeeded: true, ...retryable("reviewAlert") })
      .select("_id")
      .limit(cfg.batchSize);

    await eachSafely(pendingAlerts, async (order) => {
      if ((await sendPaymentReviewAlert(order._id)) === "sent") counters.noticesRetried += 1;
    });

    const staleReviews = await Order.find({
      paymentReviewNeeded: true,
      "paymentNotices.reviewAlert.sentAt": { $lte: new Date(Date.now() - 24 * 60 * MINUTE) },
      ...retryable("reviewFollowUp"),
    })
      .select("_id")
      .limit(cfg.batchSize);

    await eachSafely(staleReviews, async (order) => {
      if ((await sendPaymentReviewAlert(order._id, { followUp: true })) === "sent") counters.noticesRetried += 1;
    });

    res.status(200).json({
      success: true,
      message: `Cancelled ${counters.cancelled} stale Razorpay order${counters.cancelled === 1 ? "" : "s"}, recovered ${counters.recovered} that had actually been paid`,
      ...counters,
    });
  } catch (error) {
    console.error("Pending Razorpay Orders Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Resolve a Payment Review (Admin)
// ============================
// The admin has checked the Razorpay dashboard (captured, refunded or let
// an authorization lapse there — this system never does either) and
// records what they found.
export const resolvePaymentReview = async (req, res) => {
  try {
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";

    if (!note || note.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Please add a short note (up to 500 characters) on what you checked.",
      });
    }

    const order = await Order.findOneAndUpdate(
      { _id: req.params.id, paymentReviewNeeded: true },
      {
        $set: {
          paymentReviewNeeded: false,
          paymentReviewResolvedAt: new Date(),
          paymentReviewResolvedBy: String(req.user._id),
          paymentReviewNote: note,
        },
      },
      { new: true },
    ).populate("user", "name email mobile");

    if (!order) {
      return res.status(400).json({
        success: false,
        message: "This order has no open payment review.",
      });
    }

    res.status(200).json({ success: true, message: "Marked as reviewed", order });
  } catch (error) {
    console.error("Resolve Payment Review Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Mark a cancelled, paid order's refund as initiated (Full Admin) — OR-08
// ============================
// The refund itself is made by hand in the Razorpay dashboard; this records
// the amount actually refunded there, tells the customer (email + in-app
// notification) and closes an open "paid_order_cancelled" payment review.
// Recorded once: the same amount again changes nothing (and retries the
// email if it never went out); a different amount is refused.
const REFUND_REFERENCE_PATTERN = /^rfnd_[A-Za-z0-9]{1,40}$/;
// How long one request holds the email claim. Long enough that a slow
// send is not overtaken by a retry (a send that takes longer than this
// could still be repeated). Not a strict exactly-once guarantee: if the
// email goes out but saving refundEmailSentAt then fails, a later retry
// sends it again -- the safer side (a duplicate, never a missing email).
const REFUND_EMAIL_CLAIM_MS = 10 * 60 * 1000;

// "YYYY-MM-DD" as a real calendar day -> that day at 12:00 IST (so the date
// reads the same in UTC and IST); null if it isn't a real day.
const istDateFrom = (day) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T12:00:00+05:30`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  return date;
};
const istDayString = (date) =>
  new Date(new Date(date).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

const isValidRefundAmount = (amount) =>
  typeof amount === "number" &&
  Number.isFinite(amount) &&
  amount > 0 &&
  Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6;

// Sends the "refund initiated" email at most once: only the request that
// takes the claim sends it; refundEmailSentAt is set only after it went out.
const sendRefundInitiatedEmail = async (order) => {
  const now = new Date();
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      refundEmailSentAt: null,
      $or: [
        { refundEmailClaimAt: null },
        { refundEmailClaimAt: { $lt: new Date(now.getTime() - REFUND_EMAIL_CLAIM_MS) } },
      ],
    },
    { $set: { refundEmailClaimAt: now } },
    { new: true },
  );
  if (!claimed) return false;

  try {
    const sent = await emailCustomerAboutOrder(claimed, refundInitiatedMessage(claimed.refundAmount));
    if (!sent) {
      await Order.updateOne({ _id: order._id }, { $set: { refundEmailClaimAt: null } });
      return false;
    }
    await Order.updateOne({ _id: order._id }, { $set: { refundEmailSentAt: new Date() } });
    return true;
  } catch (error) {
    console.error("Refund Initiated Email Error:", error?.name || "Error");
    await Order.updateOne({ _id: order._id }, { $set: { refundEmailClaimAt: null } });
    return false;
  }
};

export const markRefundInitiated = async (req, res) => {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(String(req.params.id))) {
      return res.status(400).json({ success: false, message: "Invalid order id" });
    }

    const { amount, reference, refundedOn, notifyCustomer } = req.body || {};
    if (!isValidRefundAmount(amount)) {
      return res.status(400).json({
        success: false,
        message: "Enter the refund amount shown in Razorpay (above ₹0, at most 2 decimals).",
      });
    }
    const refundReference = typeof reference === "string" ? reference.trim() : "";
    if (reference !== undefined && reference !== null && refundReference !== "" && !REFUND_REFERENCE_PATTERN.test(refundReference)) {
      return res.status(400).json({
        success: false,
        message: 'The Razorpay refund id looks like "rfnd_..." (optional).',
      });
    }
    // C′: a refund made earlier can be recorded with its real date and
    // without telling the customer now (notifyCustomer: false).
    if (notifyCustomer !== undefined && typeof notifyCustomer !== "boolean") {
      return res.status(400).json({ success: false, message: "notifyCustomer must be true or false." });
    }
    const hasRefundedOn = refundedOn !== undefined && refundedOn !== null && refundedOn !== "";
    if (hasRefundedOn && (typeof refundedOn !== "string" || !istDateFrom(refundedOn))) {
      return res.status(400).json({ success: false, message: "The refund date must be a real date as YYYY-MM-DD." });
    }

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }
    if (order.orderStatus !== "Cancelled" || order.isPaid !== true) {
      return res.status(400).json({
        success: false,
        message: "Only a cancelled order that was paid online can be marked as refunded.",
      });
    }
    if (amount > order.totalPrice) {
      return res.status(400).json({
        success: false,
        message: `The refund can't be more than the amount paid (${formatRupees(order.totalPrice)}).`,
      });
    }
    if (hasRefundedOn) {
      // Compared as IST calendar days: not after today, not before the order.
      const todayIst = istDayString(new Date());
      const orderDayIst = istDayString(order.createdAt);
      if (refundedOn > todayIst || refundedOn < orderDayIst) {
        return res.status(400).json({
          success: false,
          message: `The refund date must be between the order date (${orderDayIst}) and today.`,
        });
      }
    }
    const skipCustomerNotice = notifyCustomer === false;

    const now = new Date();
    const refundInitiatedAt = hasRefundedOn ? istDateFrom(refundedOn) : now;
    const closesReview =
      order.paymentReviewNeeded === true && order.paymentReviewReason === "paid_order_cancelled";
    const marked = await Order.findOneAndUpdate(
      { _id: order._id, orderStatus: "Cancelled", isPaid: true, refundInitiatedAt: null },
      {
        $set: {
          refundAmount: amount,
          refundInitiatedAt,
          refundInitiatedBy: String(req.user._id),
          ...(refundReference ? { refundReference } : {}),
          ...(skipCustomerNotice && { refundEmailSkippedAt: now }),
          ...(closesReview && {
            paymentReviewNeeded: false,
            paymentReviewResolvedAt: now,
            paymentReviewResolvedBy: String(req.user._id),
            paymentReviewNote: `Refund of ${formatRupees(amount)} marked as initiated`,
          }),
        },
      },
      { new: true },
    );

    let current = marked;
    if (!marked) {
      current = await Order.findById(order._id);
      if (!current?.refundInitiatedAt) {
        return res.status(409).json({
          success: false,
          message: "This order changed while saving -- refresh and try again.",
        });
      }
      if (current.refundAmount !== amount) {
        return res.status(409).json({
          success: false,
          message: `A refund of ${formatRupees(current.refundAmount)} is already recorded for this order.`,
        });
      }
    } else if (!skipCustomerNotice) {
      const message = refundInitiatedMessage(amount);
      notifyCustomerInLanguage(marked, {
        title: message.subject,
        titleHi: message.subjectHi,
        message: `Refund of ${formatRupees(amount)} initiated to your original payment method. Order ID: ${marked._id}`,
        messageHi: `${formatRupees(amount)} का रिफंड आपके मूल भुगतान माध्यम में शुरू कर दिया गया है। ऑर्डर आईडी: ${marked._id}`,
      }).catch((error) => console.error("Refund Notification Error:", error?.name || "Error"));
    }

    // Recorded without telling the customer (C′): never email for it later.
    const emailSent = current.refundEmailSkippedAt
      ? false
      : current.refundEmailSentAt
        ? true
        : await sendRefundInitiatedEmail(current);
    const fresh = await Order.findById(order._id).populate("user", "name email mobile");

    res.status(200).json({
      success: true,
      alreadyMarked: !marked,
      emailSent: emailSent || Boolean(fresh?.refundEmailSentAt),
      order: fresh,
    });
  } catch (error) {
    console.error("Mark Refund Initiated Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// ============================
// Resend Order Status Notification (Admin)
// ============================
// For cases where a customer says they never got the original status
// email (spam filter, typo'd address, etc.) — re-sends the notification
// for the order's current status without touching orderStatus,
// statusHistory, stock, or loyalty points at all.
export const resendOrderStatusEmail = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (!ORDER_STATUS_MESSAGES[order.orderStatus]) {
      return res.status(400).json({
        success: false,
        message: `No notification email exists for status "${order.orderStatus}".`,
      });
    }

    sendOrderStatusNotification(order, order.orderStatus);

    res.status(200).json({
      success: true,
      message: "Notification resent",
    });
  } catch (error) {
    console.error("Resend Order Status Email Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// Convert Cancelled Razorpay Order to COD (Admin)
// ============================
// A customer whose online payment failed/was abandoned (the stale-order
// cron then cancelled it and restored its stock) sometimes calls to say
// "send it Cash on Delivery instead". Re-placing the order by hand loses
// the original order ID and history, so this revives the same order as
// COD: re-reserves its stock, moves it back to Pending, and records when
// it was converted. Only unpaid orders qualify — and Razorpay itself is
// asked first, so an order whose payment actually went through (just
// never verified on our side) is never turned into a second, COD charge.
// Orders that redeemed loyalty points or claimed the first-order coupon
// are refused: the cancellation already handed those back, and
// re-claiming them here would duplicate createOrder's atomic claims.
export const convertOrderToCod = async (req, res) => {
  try {
    const addCodCharge = req.body?.addCodCharge === true;

    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (!order.isActive) {
      return res.status(400).json({
        success: false,
        message: "This order is deleted — restore it before converting it",
      });
    }

    // Its parcel is still out: reviving it would take the stock a second
    // time, and the receive would then put back stock that was resold.
    if (order.stockReturnPending) {
      return res.status(400).json({
        success: false,
        message: "This order's parcel hasn't been recorded as received or lost yet — it can't be converted.",
      });
    }

    if (
      order.orderStatus !== "Cancelled" ||
      order.paymentMethod !== "Razorpay" ||
      order.isPaid ||
      order.paidAfterCancellation ||
      order.refundedAmount > 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Only a cancelled, unpaid Razorpay order can be converted to COD.",
      });
    }

    if (order.pointsRedeemed > 0 || order.firstOrderCouponApplied) {
      return res.status(400).json({
        success: false,
        message:
          "This order used loyalty points or the first-order coupon (already refunded on cancel) — please place a fresh COD order instead.",
      });
    }

    // Converting revives the order for dispatch — only for a delivery PIN
    // that is still eligible.
    const delivery = await checkDeliveryEligibility(order.shippingAddress?.pincode);

    if (!delivery.eligible) {
      return res.status(400).json({
        success: false,
        code: "DELIVERY_RESTRICTED",
        reason: delivery.reason,
        message:
          delivery.reason === "unverified"
            ? "Delivery PIN couldn't be verified right now — try again shortly."
            : "Delivery restricted — this order's PIN is outside the allowed delivery area, so it can't be converted to COD.",
      });
    }

    // Ask Razorpay first. Refused not only when money was taken
    // (captured / authorized) but also while a payment attempt is still in
    // flight (a UPI collect request can complete minutes later) or the
    // answer is unclear — any of those could charge the customer online
    // on top of the cash they'd then pay on delivery.
    const check = await reconcileRazorpayOrder(order, getPendingPaymentConfig());

    if (PAYMENT_TAKEN_VERDICTS.includes(check.verdict)) {
      return res.status(400).json({
        success: false,
        message:
          "Razorpay shows a payment on this order — check the Razorpay dashboard (refund or fulfil) instead of converting to COD.",
      });
    }

    if (check.verdict === "IN_FLIGHT") {
      return res.status(400).json({
        success: false,
        message:
          "A Razorpay payment attempt on this order is still in progress — try again in about half an hour.",
      });
    }

    if (check.verdict === "INCONCLUSIVE") {
      console.error(`Convert To COD Razorpay Check Error (order ${order._id}):`, check.error);

      return res.status(502).json({
        success: false,
        message: "Couldn't confirm the payment status with Razorpay — try again in a minute.",
      });
    }

    const setFields = {
      paymentMethod: "COD",
      orderStatus: "Pending",
      convertedToCodAt: new Date(),
      // Picked up straight away by the late-payment recheck.
      nextPaymentCheckAt: null,
    };

    if (addCodCharge && !(order.codCharge > 0)) {
      const settings = await SiteSettings.findOne().select("codCharge").lean();
      const codCharge = settings?.codCharge ?? 50;

      setFields.codCharge = codCharge;
      setFields.totalPrice = order.totalPrice + codCharge;
    }

    // Stock (the cancellation put it back on the shelf, and it may have
    // sold since) and the status claim commit together: a crash between
    // the two can no longer leave stock reserved for a still-Cancelled
    // order. Losing the claim to a concurrent request (double-click,
    // second tab, a payment landing) rolls the reservation back.
    const CLAIM_LOST = "convert-claim-lost";
    let outcome;

    try {
      outcome = await withOptionalTransaction(async (session) => {
        const stockResult = await reserveStock(order.orderItems, { session });

        if (!stockResult.success) return { stockResult };

        const claim = await Order.findOneAndUpdate(
          {
            _id: order._id,
            orderStatus: "Cancelled",
            paymentMethod: "Razorpay",
            isPaid: { $ne: true },
          },
          {
            $set: setFields,
            $push: { statusHistory: { status: "Pending", changedAt: new Date() } },
          },
          { new: true, session },
        );

        if (!claim) {
          if (!session) await restoreStock(order.orderItems);
          throw new Error(CLAIM_LOST);
        }

        return { claimed: claim };
      });
    } catch (error) {
      if (error instanceof TransactionsUnavailableError) {
        return res.status(503).json({
          success: false,
          message: "Converting orders is temporarily unavailable — nothing was changed, please try again shortly.",
        });
      }

      if (error.message !== CLAIM_LOST) throw error;

      return res.status(409).json({
        success: false,
        message: "This order was just changed elsewhere — refresh and try again.",
      });
    }

    if (outcome.stockResult) {
      return res.status(400).json({
        success: false,
        message: `Sorry, "${outcome.stockResult.failedItemName}" doesn't have enough stock available.`,
      });
    }

    const { claimed } = outcome;

    await postSafely(syncOrder, claimed._id);

    notifyUser({
      userId: claimed.user,
      type: "order_status",
      title: "Your order is confirmed as Cash on Delivery",
      message: `Order ID: ${claimed._id} — pay ₹${claimed.totalPrice} on delivery.`,
      link: `/my-orders/${claimed._id}`,
    });

    res.status(200).json({
      success: true,
      message: "Order converted to Cash on Delivery",
      order: claimed,
    });
  } catch (error) {
    console.error("Convert Order To COD Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

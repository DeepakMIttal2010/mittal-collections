import mongoose from "mongoose";
import ReturnRequest, { OPEN_RETURN_STATUSES, RETURN_REASON_MAX_LENGTH } from "../models/ReturnRequest.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import SiteSettings from "../models/SiteSettings.js";
import { sendEmail } from "../config/mailer.js";
import { notifyUser } from "../utils/notify.js";
import { returnedValueFor } from "../utils/returnValue.js";
import { restoreStock, notifyRestocked } from "./orderController.js";
import { clawBackForReturn, restoreRedeemedForReturn } from "../utils/loyaltyPoints.js";
import { reverseReviewBonusIfFullyReturned } from "../utils/reviewBonus.js";
import { withOptionalTransaction, TransactionsUnavailableError } from "../utils/orderTransactions.js";
import { escapeHtml } from "../utils/escapeHtml.js";
import { syncReturn, postSafely, returnLineOf } from "../utils/accountingPosting.js";
import { lineReturnTerms } from "../utils/returnTerms.js";

const notifyAdmin = async (returnRequest) => {
  try {
    const settings = await SiteSettings.findOne();

    if (!settings?.email) return;

    await sendEmail({
      meta: { type: "admin_return_new", orderId: returnRequest.order?._id ?? returnRequest.order },
      to: settings.email,
      subject: `New return request: ${returnRequest.productName}`,
      html: `
        <p>A customer requested a return.</p>
        <p><strong>Product:</strong> ${escapeHtml(returnRequest.productName)} (Qty: ${returnRequest.quantity})</p>
        <p><strong>Reason:</strong> ${escapeHtml(returnRequest.reason)}</p>
        <p><a href="${process.env.CLIENT_URL}/admin/returns">View in admin panel</a></p>
      `,
    });
  } catch (error) {
    console.error("Notify Admin (Return) Error:", error);
  }
};

// Refund wording by how the order was paid (OR-03, owner-approved
// 2026-11-27, same as the returns policy). A COD order has no payment
// method to send money back to: the team arranges UPI or bank transfer
// by hand, so no number of days is promised.
const ONLINE_REFUND_TEXT =
  "Refunds for online payments will be processed to the original payment method within 5–7 business days.";
const COD_REFUND_TEXT =
  "For Cash on Delivery (COD) orders, refunds will be arranged through UPI or bank transfer. Our team will contact you to collect the required details.";

const refundTextFor = async (returnRequest) => {
  const order = await Order.findById(returnRequest.order).select("paymentMethod").lean();
  return order?.paymentMethod === "COD" ? COD_REFUND_TEXT : ONLINE_REFUND_TEXT;
};

const notifyCustomer = async (returnRequest, customerEmail) => {
  try {
    const refundText =
      returnRequest.status === "Refunded" ? await refundTextFor(returnRequest) : "";
    await sendEmail({
      meta: { type: "return_status", userId: returnRequest.user?._id ?? returnRequest.user, orderId: returnRequest.order?._id ?? returnRequest.order },
      to: customerEmail,
      subject: `Your return request is now "${returnRequest.status}"`,
      html: `
        <p>Hi,</p>
        <p>Your return request for <strong>${escapeHtml(returnRequest.productName)}</strong> is now:
          <strong>${escapeHtml(returnRequest.status)}</strong>
        </p>
        ${refundText ? `<p>${refundText}</p>` : ""}
        ${returnRequest.adminNote ? `<p>Note from our team: ${escapeHtml(returnRequest.adminNote)}</p>` : ""}
        <p><a href="${process.env.CLIENT_URL}/returns">View your returns</a></p>
      `,
    });
  } catch (error) {
    console.error("Notify Customer (Return) Error:", error);
  }
};

// ============================
// CREATE RETURN REQUEST (Customer)
// ============================
export const createReturnRequest = async (req, res) => {
  try {
    const { orderId, productId, quantity, reason, size } = req.body;

    // orderId/productId come straight from the request body (unlike a
    // route param, which Express always parses as a plain string) — an
    // object payload like {"$gt": ""} here would otherwise flow into
    // Order.findById/Product.findById and the ReturnRequest.findOne
    // query below as a raw Mongo query operator instead of a literal id.
    // The explicit typeof check (not just ObjectId.isValid, which also
    // accepts 12-byte buffers) is what closes off an object-shaped
    // payload in a way static analysis can actually verify.
    if (
      typeof orderId !== "string" ||
      typeof productId !== "string" ||
      !mongoose.Types.ObjectId.isValid(orderId) ||
      !mongoose.Types.ObjectId.isValid(productId) ||
      // Text only: an array or object here threw on .trim() (a 500).
      typeof reason !== "string" ||
      !reason.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Order, product and reason are required",
      });
    }

    // Stored and emailed to the admin, so kept to a sensible size (OR-06).
    if (reason.trim().length > RETURN_REASON_MAX_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Reason must be ${RETURN_REASON_MAX_LENGTH} characters or fewer`,
      });
    }

    // Optional: which size of the product is coming back. Same reasoning as
    // the id checks above -- only a plain string may reach the queries below.
    if (size !== undefined && size !== null && (typeof size !== "string" || size.length > 100)) {
      return res.status(400).json({
        success: false,
        message: "Invalid size",
      });
    }

    const safeOrderId = orderId;
    const safeProductId = productId;
    // Real ObjectId instances (not just validated strings) for the raw
    // query-filter/document objects below — guarantees those object
    // literals can never carry an object-shaped value.
    const orderObjectId = new mongoose.Types.ObjectId(orderId);
    const productObjectId = new mongoose.Types.ObjectId(productId);

    const order = await Order.findById(safeOrderId);

    if (!order || order.user.toString() !== req.user._id.toString()) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (order.orderStatus !== "Delivered") {
      return res.status(400).json({
        success: false,
        message: "Only delivered orders can be returned",
      });
    }

    // One order can hold the same product in several sizes, each its own
    // line with its own price and quantity. Matching by product alone
    // always took the first line: a return of the second size was filed
    // (and capped, and priced) as the first, and then blocked as a
    // duplicate of it. A request without a size -- an older client -- still
    // works when the product has just one line on the order (deep bug
    // sweep M1-B, 2026-11-13).
    const productLines = order.orderItems.filter(
      (item) => item.product.toString() === safeProductId,
    );

    if (productLines.length === 0) {
      return res.status(404).json({
        success: false,
        message: "This product is not part of that order",
      });
    }

    const wantedSize = typeof size === "string" ? size.trim() : null;

    if (wantedSize === null && productLines.length > 1) {
      return res.status(400).json({
        success: false,
        message: "This product is on your order in more than one size — please choose which size you're returning",
      });
    }

    const orderItem =
      wantedSize === null
        ? productLines[0]
        : productLines.find((item) => (item.size || "") === wantedSize);

    if (!orderItem) {
      return res.status(404).json({
        success: false,
        message: "That size of this product is not part of that order",
      });
    }

    // Every return on this line except Rejected ones: an open one blocks a
    // new request; open and Refunded ones both use up quantity (admin
    // audit RC-02 -- a closed return no longer blocks returning the rest).
    // The open-return check is the fast path for the common sequential
    // case; two truly concurrent submissions (double-click, two tabs) are
    // stopped by the partial unique index on {order, product, size} (see
    // ReturnRequest.js) and the duplicate-key handling below.
    const lineReturns = await ReturnRequest.find({
      order: orderObjectId,
      product: productObjectId,
      size: orderItem.size || "",
      status: { $ne: "Rejected" },
    })
      .select("status quantity")
      .lean();

    if (lineReturns.some((r) => OPEN_RETURN_STATUSES.includes(r.status))) {
      return res.status(400).json({
        success: false,
        message: "A return request already exists for this item",
      });
    }

    const alreadyReturned = lineReturns.reduce((sum, r) => sum + (r.quantity || 0), 0);
    const remainingQty = orderItem.quantity - alreadyReturned;

    if (remainingQty <= 0) {
      return res.status(400).json({
        success: false,
        message: "All units of this item have already been returned",
      });
    }

    // Capped at what is still returnable, as it always was at the line's
    // quantity.
    const requestedQty = Math.min(
      Math.max(parseInt(quantity, 10) || 1, 1),
      remainingQty,
    );

    const product = await Product.findById(safeProductId);

    const settings = await SiteSettings.findOne();
    // The terms the line was sold with (OR-02); older lines read the
    // product as it is now. A product that no longer exists is refused
    // either way, as before.
    const { isReturnable, periodDays } = lineReturnTerms(
      orderItem,
      product,
      settings?.defaultReturnPeriodDays || 7,
    );

    if (!product || !isReturnable) {
      return res.status(400).json({
        success: false,
        message: "This product is not eligible for return",
      });
    }

    if (!order.deliveredAt) {
      return res.status(400).json({
        success: false,
        message: "This order has no delivery date on record",
      });
    }

    const deadline = new Date(order.deliveredAt);
    deadline.setDate(deadline.getDate() + periodDays);

    if (new Date() > deadline) {
      return res.status(400).json({
        success: false,
        message: "The return window for this item has closed",
      });
    }

    const returnRequest = await ReturnRequest.create({
      order: orderObjectId,
      user: req.user._id,
      product: productObjectId,
      productName: orderItem.name,
      productImage: orderItem.image,
      quantity: requestedQty,
      reason: reason.trim(),
      size: orderItem.size || "",
    });

    notifyAdmin(returnRequest).catch(() => {});

    res.status(201).json({
      success: true,
      returnRequest,
    });
  } catch (error) {
    // The partial unique index on {order, product, size} (see
    // ReturnRequest.js) is what actually stops two concurrent
    // submissions (double-click, two tabs) from both creating a live
    // return request for the same item — an application-level
    // findOne-then-create check can't fully close that race. The loser
    // gets a duplicate-key error here instead of a real validation
    // failure; surface it as the same "already exists" message the old
    // pre-check gave, not a generic 500.
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "A return request already exists for this item",
      });
    }

    console.error("Create Return Request Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET MY RETURN REQUESTS (Customer)
// ============================
export const getMyReturnRequests = async (req, res) => {
  try {
    // Only what the customer's Returns page shows or may need -- not the
    // internal bookkeeping flags (stockRestored, pointsClawedBack,
    // isSeenByAdmin) or the user id (OR-07).
    const returns = await ReturnRequest.find({ user: req.user._id })
      .select(
        "order product productName productImage quantity size reason status adminNote refundedAt createdAt updatedAt",
      )
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      returns,
    });
  } catch (error) {
    console.error("Get My Return Requests Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET ALL RETURN REQUESTS (Admin)
// ============================
export const getAllReturnRequestsAdmin = async (req, res) => {
  try {
    const filter = {};

    // typeof guard, not just truthiness -- an object-shaped query param
    // (e.g. ?status[$ne]=x) would otherwise flow straight into this
    // Mongo filter as a raw operator object instead of a literal value.
    if (typeof req.query.status === "string") filter.status = req.query.status;

    // Safety ceiling, not real pagination — see getAllOrders' own
    // comment (orderController.js) for why this pattern was chosen here
    // over a full pagination rework.
    const returns = await ReturnRequest.find(filter)
      .populate("user", "name email")
      .populate("order", "totalPrice")
      .sort({ createdAt: -1 })
      .limit(2000);

    res.status(200).json({
      success: true,
      returns,
    });
  } catch (error) {
    console.error("Get All Return Requests Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// Explicit state machine for admin return-status transitions. Self-loops
// are allowed so a double-click / UI retry of the same status (the
// <select> in AdminReturns.jsx has no disabled-while-saving guard) stays
// a harmless no-op, same as the stockRestored/pointsClawedBack flags
// already make the side effects themselves idempotent. Rejected and
// Refunded are terminal — no escaping either one. Both Requested and
// Approved can still jump straight to Refunded (skipping "Picked Up")
// since that's a real, intentional admin workflow (see the comment
// below on the stock-restore block) — this only closes the genuinely
// nonsensical jumps, like Rejected -> Refunded phantom-restocking an
// item that was never accepted back.
const RETURN_STATUS_TRANSITIONS = {
  Requested: ["Requested", "Approved", "Rejected", "Picked Up", "Refunded"],
  Approved: ["Approved", "Rejected", "Picked Up", "Refunded"],
  "Picked Up": ["Picked Up", "Refunded"],
  Rejected: ["Rejected"],
  Refunded: ["Refunded"],
};

const sendOrderCancelled = (res) =>
  res.status(409).json({
    success: false,
    message:
      "This order was cancelled, so its stock and points were already reversed — this return can't be picked up or refunded. Mark it Rejected and handle any refund manually.",
  });

// ============================
// UPDATE RETURN STATUS (Admin)
// ============================
export const updateReturnStatus = async (req, res) => {
  try {
    const { status, adminNote } = req.body;

    if (
      !["Requested", "Approved", "Rejected", "Picked Up", "Refunded"].includes(
        status,
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid status",
      });
    }

    let returnRequest = await ReturnRequest.findById(req.params.id).populate(
      "user",
      "name email",
    );

    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    const originalStatus = returnRequest.status;
    const allowedNext = RETURN_STATUS_TRANSITIONS[originalStatus] || [];
    if (!allowedNext.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot move a return from "${originalStatus}" to "${status}"`,
      });
    }

    // Cancelling the whole order already put back every piece not yet
    // restocked by a return, and reversed its points — so a return still
    // open at that point must not restock or refund it all over again
    // (Picked Up / Refunded did, double-counting stock). It can still be
    // closed as Rejected. A return whose stock was already back before the
    // cancellation (stockRestored) was left out of it, and can still go on
    // to Refunded: nothing is restocked twice and the points clawback finds
    // the order's earn already reversed (deep bug sweep, 2026-10-29).
    // This early read only gives the usual case its answer quickly; the
    // conditional write on the order inside the transaction below is what
    // actually holds when a cancellation lands at the same moment.
    const movesStock = ["Picked Up", "Refunded"].includes(status);
    const mustFindOrderOpen = movesStock && !returnRequest.stockRestored;

    if (mustFindOrderOpen) {
      const order = await Order.findById(returnRequest.order).select("orderStatus").lean();

      if (order?.orderStatus === "Cancelled") return sendOrderCancelled(res);
    }

    // The refund is worked out from the order line this return is for. A
    // return saved without a size, on an order holding the product in
    // several sizes, can't be tied to one of them -- refuse it here, before
    // anything is written, rather than refund the first size's price.
    // (An order's lines never change after it is placed, so the line found
    // inside the transaction below is this same one.)
    if (status === "Refunded" && !returnRequest.pointsClawedBack) {
      const order = await Order.findById(returnRequest.order).select("orderItems").lean();

      if (order && returnLineOf(order, returnRequest).ambiguous) {
        return res.status(409).json({
          success: false,
          message:
            "This order has this product in more than one size and the return doesn't say which size came back, so the refund can't be worked out. Handle this refund manually.",
        });
      }
    }

    // Claims the transition atomically (scoped to the status AT READ
    // TIME), same pattern as orderController.js's updateOrderStatus —
    // two concurrent requests for the same return (a double-click on
    // the admin <select>, which has no disabled-while-saving guard, or
    // two admin tabs) previously both passed the checks above, both
    // wrote via a plain .save() below, and both fired the customer
    // email/notification unconditionally (deep bug sweep, 2026-10-19).
    // A losing concurrent request's update now matches nothing.
    const claimStatus = (session) =>
      ReturnRequest.findOneAndUpdate(
        { _id: returnRequest._id, status: originalStatus },
        {
          $set: {
            status,
            ...(adminNote !== undefined ? { adminNote } : {}),
            ...(status === "Refunded" && originalStatus !== "Refunded" ? { refundedAt: new Date() } : {}),
          },
        },
        { new: true, session },
      ).populate("user", "name email");

    // Stock comes back the moment the item is physically back in hand —
    // "Picked Up" normally, but also covers an admin jumping straight to
    // "Refunded" without a separate pickup step recorded.
    //
    // The stockRestored/pointsClawedBack flags below are claimed via an
    // atomic findOneAndUpdate (not just an in-memory `if (!flag)` check
    // before the later .save()) — two concurrent requests for the same
    // return (a double-click on the admin status <select>, which has no
    // disabled-while-saving guard, or two admin tabs) could otherwise
    // both read the flag as false before either write lands, and both
    // restore stock / claw back points for one physical return.
    //
    // The status claim, the stock and the points all commit in one
    // transaction, opened by a conditional write on the order: an admin
    // Cancel writes the same order in its own transaction, so whichever
    // of the two comes second hits a write conflict and is retried on
    // fresh data — the cancellation then leaves out a return already
    // restocked, or this finds the order Cancelled and changes nothing.
    // Without it a cancellation landing between the check above and the
    // restock (or holding the product while this one restocked it) put the
    // same piece back twice (deep bug sweep R2, 2026-11-03).
    let restocked = [];

    const moveStock = async (session) => {
      restocked = [];

      if (mustFindOrderOpen) {
        const open = await Order.updateOne(
          { _id: returnRequest.order, orderStatus: { $ne: "Cancelled" } },
          { $set: { updatedAt: new Date() } },
          { session },
        );

        if (open.matchedCount === 0 && (await Order.exists({ _id: returnRequest.order }).session(session))) {
          return { orderCancelled: true };
        }
      }

      const claimed = await claimStatus(session);
      if (!claimed) return { claimLost: true };

      const claimedStock = await ReturnRequest.findOneAndUpdate(
        { _id: claimed._id, stockRestored: false },
        { $set: { stockRestored: true, stockRestoredAt: new Date() } },
        { session },
      );

      if (claimedStock) {
        restocked = await restoreStock(
          [{ product: claimed.product, quantity: claimed.quantity, size: claimed.size }],
          { session },
        );
        claimed.stockRestored = true;
      }

      // Takes back the returned item's share of the order's loyalty earn —
      // from the pending amount if the order's points haven't been credited
      // yet, otherwise from the balance (see clawBackForReturn). The flag
      // claim, refundedAmount and the points change commit together, so a
      // crash can't record the refund without the clawback or the other way
      // round, and a retry can't take the points twice.
      if (status === "Refunded") {
        const claim = await ReturnRequest.findOneAndUpdate(
          { _id: claimed._id, pointsClawedBack: false },
          { $set: { pointsClawedBack: true } },
          { session },
        );

        if (claim) {
          const order = await Order.findById(claimed.order).session(session);
          const orderItem = order ? returnLineOf(order, claimed).item : null;

          if (order && orderItem) {
            // Same prorated-discount figure the books post -- see utils/returnValue.js.
            const returnedValue = returnedValueFor(order, orderItem, claimed.quantity);

            // Revenue tracking — independent of whether this order ever
            // earned loyalty points. See Order.js's refundedAmount comment.
            const updatedOrder = await Order.findByIdAndUpdate(
              order._id,
              { $inc: { refundedAmount: returnedValue } },
              { new: true, session },
            );

            // LY-01: give back this item's share of the points redeemed on
            // the order — before the earn clawback below, so points the
            // customer already spent are netted here rather than recorded
            // as owed (owner D3). Worked out from every refunded return of
            // the order so far, this one included (its pointsClawedBack
            // claim above is already in this transaction).
            const refundedReturns = await ReturnRequest.find({ order: order._id, pointsClawedBack: true })
              .select("product size quantity")
              .session(session)
              .lean();
            const refundedRawValue = refundedReturns.reduce((sum, rr) => {
              const line = returnLineOf(updatedOrder, rr).item;
              return sum + (line ? line.price * rr.quantity : 0);
            }, 0);

            await restoreRedeemedForReturn({
              order: updatedOrder,
              returnRequest: claimed,
              refundedRawValue,
              session,
            });

            await clawBackForReturn({ order: updatedOrder, returnRequest: claimed, session });

            // The last kept unit of this product on the order is now
            // refunded: its review bonus goes too, in this same
            // transaction (a partial return leaves it alone).
            await reverseReviewBonusIfFullyReturned({
              order: updatedOrder,
              productId: claimed.product,
              session,
            });
          }

          claimed.pointsClawedBack = true;
        }
      }

      return { claimed };
    };

    let outcome;

    try {
      outcome = movesStock
        ? await withOptionalTransaction(moveStock)
        : { claimed: await claimStatus(null) };
    } catch (error) {
      if (!(error instanceof TransactionsUnavailableError)) throw error;

      return res.status(503).json({
        success: false,
        message: "Updating returns is temporarily unavailable — nothing was changed, please try again shortly.",
      });
    }

    if (outcome.orderCancelled) return sendOrderCancelled(res);

    if (!outcome.claimed) {
      return res.status(409).json({
        success: false,
        message: "This return's status was just changed elsewhere — refresh and try again.",
      });
    }

    returnRequest = outcome.claimed;
    notifyRestocked(restocked);

    // status/adminNote are already persisted via the atomic claim above;
    // stockRestored/pointsClawedBack (if touched) are each already
    // persisted via their own atomic claims above too — nothing left
    // needing a plain .save() here.

    // Self-loops (Requested->Requested etc.) are deliberately allowed by
    // RETURN_STATUS_TRANSITIONS so a double-click/UI retry stays a
    // harmless no-op -- but "harmless" previously still meant re-sending
    // "Your return request is now X" on every save, including an admin
    // just editing adminNote with the status unchanged. Only notify on
    // an actual transition.
    if (status !== originalStatus) {
      notifyCustomer(returnRequest, returnRequest.user.email).catch(() => {});
      notifyUser({
        userId: returnRequest.user._id,
        type: "return_status",
        title: `Your return request is now "${returnRequest.status}"`,
        message: returnRequest.productName,
        link: "/returns",
      });
    }

    // Refund / restocked item -> sales-return and stock vouchers.
    await postSafely(syncReturn, returnRequest._id);

    res.status(200).json({
      success: true,
      returnRequest,
    });
  } catch (error) {
    console.error("Update Return Status Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// MARK SEEN (Admin)
// ============================
export const markReturnSeen = async (req, res) => {
  try {
    const returnRequest = await ReturnRequest.findByIdAndUpdate(
      req.params.id,
      { isSeenByAdmin: true },
      { new: true },
    );

    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    res.status(200).json({
      success: true,
      returnRequest,
    });
  } catch (error) {
    console.error("Mark Return Seen Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

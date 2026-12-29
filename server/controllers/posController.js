import mongoose from "mongoose";
import Product from "../models/Product.js";
import User from "../models/User.js";
import OfflineSale, { POS_PAYMENT_METHODS, POS_RECEIPT_METHODS } from "../models/OfflineSale.js";
import OfflineSaleCost from "../models/OfflineSaleCost.js";
import LoyaltyLot from "../models/LoyaltyLot.js";
import {
  getLoyaltySettings,
  pointsEarnedFor,
  applyLoyaltyPointsChange,
} from "../utils/loyaltyPoints.js";
import { withOptionalTransaction } from "../utils/orderTransactions.js";
import { istDayStart, istDayEnd, istTodayString } from "../utils/istDate.js";
import { syncPosSale, removePosReceipt, postSafely } from "../utils/accountingPosting.js";
import { getSettings } from "../utils/accounting.js";
import { parseIstDate, toIstDateString } from "../utils/recurringExpenses.js";

const toPaise = (rupees) => Math.round((Number(rupees) || 0) * 100);

// An optional "YYYY-MM-DD" day from the form. Blank or today -> the current
// moment; an earlier day -> noon IST of that day. Never in the future, and
// never before the books start (it could not be posted to the accounts).
const parsePastDay = async (value, label) => {
  if (value === undefined || value === "" || value === istTodayString()) return { date: new Date() };

  const date = parseIstDate(value);
  if (!date) return { error: `${label} is not valid` };
  if (value > istTodayString()) return { error: `${label} can't be in the future` };

  const { booksStartDate } = await getSettings();
  const start = toIstDateString(booksStartDate);
  if (value < start) return { error: `${label} can't be before the books start (${start})` };

  return { date };
};

// Udhaar needs someone to collect it from.
const creditCustomerError = (paymentMethod, name, mobile) =>
  paymentMethod === "Credit" &&
  (typeof name !== "string" || !name.trim() || !/^[6-9]\d{9}$/.test(mobile || ""))
    ? "A credit (udhaar) sale needs the customer's name and 10-digit mobile number"
    : null;

const cleanComment = (value) => (typeof value === "string" ? value.trim().slice(0, 500) : "");

const HAS_PAYMENTS_MESSAGE =
  "Payments have been received on this credit sale — remove those payment entries first.";

// Shared by recordOfflineSale and updateOfflineSale — validates and
// normalizes the raw cart payload into plain objects with real
// ObjectId/Number values before anything touches a Mongo query. See the
// inline comment at the original call site (recordOfflineSale) for why
// this can't just check `!item.productId` truthiness.
const parseSafeItems = (rawItems) => {
  let items;
  try {
    items = typeof rawItems === "string" ? JSON.parse(rawItems) : rawItems;
  } catch {
    return { error: "Cart is empty" };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { error: "A sale must have at least one item" };
  }

  const safeItems = [];

  for (const item of items) {
    const qty = Number(item.quantity);
    const price = Number(item.unitPrice);

    if (
      typeof item.productId !== "string" ||
      !mongoose.Types.ObjectId.isValid(item.productId) ||
      // Whole units only, same rule as online orders' verifyOrderItems —
      // 1.5 used to pass and wrote fractional stock and sale lines.
      !Number.isInteger(qty) ||
      qty < 1 ||
      !price ||
      price < 0
    ) {
      return { error: "Each item needs a product, a valid quantity and price" };
    }

    safeItems.push({
      productId: new mongoose.Types.ObjectId(item.productId),
      quantity: qty,
      unitPrice: price,
      size: typeof item.size === "string" ? item.size : "",
      priceOverrideReason:
        typeof item.priceOverrideReason === "string"
          ? item.priceOverrideReason.trim()
          : "",
    });
  }

  return { safeItems };
};

// Shared by recordOfflineSale and updateOfflineSale — builds the final
// per-item sale records, cross-checking each typed unitPrice against
// the product/variant's real catalog price (`products[i]`, the fresh
// doc reserveStockForItems already fetched, so no extra query needed).
// A POS sale previously trusted a staff-typed price outright with no
// cross-check at all — unlike verifyOrderItems/createOrder's
// established pattern for online orders — which meant totalAmount and
// any loyalty points earned were only ever as trustworthy as whatever
// was typed in. In-person retail legitimately needs some flexibility
// here (haggling, a damaged-item discount), so this doesn't block a
// deviation outright — it just requires a reason, the same
// accountability `adjustLoyaltyPoints` already requires for its own
// manual override, creating an audit trail where there was none.
// Cost snapshot for the books (see models/OfflineSaleCost.js). Best-effort:
// a failure here must never fail or roll back a real sale; a sale with no
// snapshot is simply skipped by the cost-of-goods posting.
const saveSaleCost = async (saleId, safeItems, products) => {
  try {
    const items = safeItems.map((item, i) => {
      const product = products[i];
      const variant = item.size ? product.variants?.find((v) => v.size === item.size) : null;

      return {
        product: product._id,
        size: item.size || "",
        quantity: item.quantity,
        unitPurchasePrice: (variant ? variant.purchasePrice : product.purchasePrice) || 0,
        unitMiscExpenses: product.miscExpenses || 0,
      };
    });

    await OfflineSaleCost.findOneAndUpdate({ sale: saleId }, { $set: { items } }, { upsert: true });
  } catch (error) {
    console.error("POS cost snapshot failed for sale", saleId, error);
  }
};

const buildSaleItems = (safeItems, products) => {
  const saleItems = [];

  for (let i = 0; i < safeItems.length; i += 1) {
    const item = safeItems[i];
    const product = products[i];
    const variant = item.size
      ? product.variants?.find((v) => v.size === item.size)
      : null;
    const catalogPrice = variant ? variant.price : product.price;
    const isOverride = Math.abs(item.unitPrice - catalogPrice) > 0.01;

    if (isOverride && !item.priceOverrideReason) {
      return {
        error: `"${product.name}" is priced at ₹${item.unitPrice}, but the catalog price is ₹${catalogPrice} — add a reason for the price change to continue.`,
      };
    }

    saleItems.push({
      product: product._id,
      productName: product.name,
      size: item.size || "",
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      originalPrice: catalogPrice,
      priceOverrideReason: isOverride ? item.priceOverrideReason : "",
      subtotal: item.quantity * item.unitPrice,
    });
  }

  return { saleItems };
};

// GET /api/admin/pos/product/:id — what the QR code link resolves to.
export const getProductForPOS = async (req, res) => {
  try {
    // A reprinted/tampered QR label can encode an id that was never a
    // real ObjectId — without this check, Product.findById throws a
    // CastError that falls into the generic catch below as a 500
    // "Server Error" instead of the same graceful 404 a
    // valid-but-missing id already gets.
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const product = await Product.findById(req.params.id).select(
      "name image price stock variants isActive",
    );

    // A soft-deleted/discontinued product (deleteProduct only ever sets
    // isActive: false, stock is untouched) can still have its printed
    // shelf QR label around — that label permanently encodes this
    // product's id (ProductQRLabel.jsx), so without this check a scan
    // completes a sale for something the admin already pulled from sale.
    if (!product || !product.isActive) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({ success: true, product });
  } catch (error) {
    console.error("Get Product For POS Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// GET /api/admin/pos/customer?mobile=XXXXXXXXXX
export const lookupCustomerByMobile = async (req, res) => {
  try {
    const { mobile } = req.query;

    if (!mobile) {
      return res.status(400).json({ success: false, message: "Mobile number is required" });
    }

    const customer = await User.findOne({ mobile, role: "user" }).select(
      "name mobile loyaltyPoints",
    );

    res.status(200).json({
      success: true,
      customer: customer || null,
    });
  } catch (error) {
    console.error("Lookup Customer Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// Atomic-ish stock reservation across every item in the cart — mirrors
// orderController's reserveStock/restoreStock: decrement each item, and if
// any one fails (not enough stock), roll back the ones already decremented
// rather than leaving a partial sale's worth of stock gone. For a variant
// item (item.size set), both the specific variant's stock AND the
// top-level stock (kept as a sum-of-variants rollup, see Product.js) are
// decremented in the same update — POS previously only ever touched
// top-level stock, which let a variant product be sold in-store without
// its specific size's stock ever changing (still oversellable online) and
// then have the deduction silently erased the next time the product was
// edited (updateProduct recomputes top-level stock from the variants sum).
const reserveStockForItems = async (items) => {
  const reserved = [];

  for (const item of items) {
    // isActive: true here (not just at the lookup step above) means a
    // sale can't complete for a since-deactivated product even if that
    // lookup was bypassed and a stale/known product id posted directly.
    const updated = item.size
      ? await Product.findOneAndUpdate(
          {
            _id: item.productId,
            isActive: true,
            stock: { $gte: item.quantity },
            variants: {
              $elemMatch: { size: item.size, stock: { $gte: item.quantity } },
            },
          },
          { $inc: { stock: -item.quantity, "variants.$[v].stock": -item.quantity } },
          { new: true, arrayFilters: [{ "v.size": item.size }] },
        )
      : await Product.findOneAndUpdate(
          { _id: item.productId, isActive: true, stock: { $gte: item.quantity } },
          { $inc: { stock: -item.quantity } },
          { new: true },
        );

    if (!updated) {
      await restoreStockForItems(
        reserved.map((r) => ({
          productId: r.product._id,
          quantity: r.quantity,
          size: r.size,
        })),
      );

      return { success: false, failedProductId: item.productId, product: null };
    }

    reserved.push({ product: updated, quantity: item.quantity, size: item.size || "" });
  }

  return { success: true, products: reserved.map((r) => r.product) };
};

// Reverses reserveStockForItems — shared by its own rollback-on-partial-
// failure path above and by recordOfflineSale below, when the sale itself
// can't be saved after stock has already been decremented for it.
const restoreStockForItems = async (items) => {
  for (const item of items) {
    if (item.size) {
      await Product.findOneAndUpdate(
        { _id: item.productId, "variants.size": item.size },
        { $inc: { stock: item.quantity, "variants.$[v].stock": item.quantity } },
        { arrayFilters: [{ "v.size": item.size }] },
      );
    } else {
      await Product.findByIdAndUpdate(item.productId, {
        $inc: { stock: item.quantity },
      });
    }
  }
};

// In-store points are credited at the sale itself (there is no in-store
// return window to wait out — a sale is corrected by editing, voiding or
// deleting it). Each version of a sale (loyaltyRevision) gets its own
// award/reversal keys, so a retried request can't apply either twice.
const awardPosPoints = (sale, userId, points, description, session = null) =>
  applyLoyaltyPointsChange({
    userId,
    type: "earned",
    source: "pos",
    points,
    key: `pos:${sale._id}:${sale.loyaltyRevision || 0}`,
    offlineSale: sale._id,
    description,
    session,
  });

const reversePosPoints = async (sale, description, session = null) => {
  if (!(sale.loyaltyPointsAwarded > 0) || !sale.customerUser) return null;

  const revision = sale.loyaltyRevision || 0;
  const lot = await LoyaltyLot.findOne({ key: `pos:${sale._id}:${revision}` })
    .select("_id")
    .session(session);

  return applyLoyaltyPointsChange({
    userId: sale.customerUser,
    type: "clawback",
    source: "pos",
    points: -sale.loyaltyPointsAwarded,
    key: `pos-reverse:${sale._id}:${revision}`,
    offlineSale: sale._id,
    description,
    preferLotIds: lot ? [lot._id] : [],
    allowShortfall: true,
    session,
  });
};

// POST /api/admin/pos/sale
// body: { items: [{ productId, quantity, unitPrice, size? }], paymentMethod, customerMobile, customerName }
export const recordOfflineSale = async (req, res) => {
  try {
    const { paymentMethod, customerMobile, customerName } = req.body;

    // An object here (e.g. {"$gt": ""}) would otherwise flow straight
    // into the User.findOne query below as a query operator instead of
    // a literal mobile number — same NoSQL-injection class
    // authController.js's register() already guards against.
    if (customerMobile !== undefined && typeof customerMobile !== "string") {
      return res.status(400).json({
        success: false,
        message: "Invalid customer mobile number",
      });
    }

    const { safeItems, error: itemsError } = parseSafeItems(req.body.items);

    if (itemsError) {
      return res.status(400).json({ success: false, message: itemsError });
    }

    if (!POS_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Select a valid payment method",
      });
    }

    const customerError = creditCustomerError(paymentMethod, customerName, customerMobile);
    if (customerError) {
      return res.status(400).json({ success: false, message: customerError });
    }

    const { date: saleDate, error: dateError } = await parsePastDay(req.body.saleDate, "Sale date");
    if (dateError) {
      return res.status(400).json({ success: false, message: dateError });
    }

    const stockResult = await reserveStockForItems(safeItems);

    if (!stockResult.success) {
      const failedProduct = await Product.findById(
        stockResult.failedProductId,
      ).select("name stock isActive");

      let message = "One of the items is out of stock";
      if (failedProduct && !failedProduct.isActive) {
        message = `"${failedProduct.name}" is no longer available for sale`;
      } else if (failedProduct) {
        message = `Only ${failedProduct.stock} of "${failedProduct.name}" in stock`;
      }

      return res.status(400).json({
        success: false,
        message,
      });
    }

    const { saleItems, error: priceError } = buildSaleItems(
      safeItems,
      stockResult.products,
    );

    if (priceError) {
      await restoreStockForItems(safeItems);
      return res.status(400).json({ success: false, message: priceError });
    }

    const subtotal = saleItems.reduce((sum, i) => sum + i.subtotal, 0);

    // Clamp so a mistyped discount can never push the total below 0 or
    // exceed the cart's own subtotal.
    const discountAmount = Math.min(
      Math.max(Number(req.body.discountAmount) || 0, 0),
      subtotal,
    );
    const totalAmount = subtotal - discountAmount;

    // Re-derived immediately before the query as its own fresh
    // string-or-empty value — see updateOfflineSale's identical comment
    // on why this sits right next to the query rather than relying on
    // the type guard several lines/awaits earlier.
    const safeCustomerMobile =
      typeof customerMobile === "string" ? customerMobile : "";

    let customerUser = null;
    if (safeCustomerMobile) {
      customerUser = await User.findOne({
        mobile: safeCustomerMobile,
        role: "user",
      });
    }

    let loyaltyPointsAwarded = 0;
    if (customerUser) {
      const settings = await getLoyaltySettings();
      loyaltyPointsAwarded = pointsEarnedFor(totalAmount, settings.earnRate);
    }

    // The sale record is saved BEFORE loyalty points are actually credited
    // (applyLoyaltyPointsChange, a real write to the customer's balance) —
    // previously it was the other way round, so a failure saving the sale
    // (a DB blip, a validation edge case) left stock already decremented
    // and points already credited with no OfflineSale document to explain
    // either one. Saving the sale first means a failure here can still be
    // cleanly rolled back (stock restored, no points touched yet); a
    // failure crediting points *after* the sale is already recorded is the
    // lesser, recoverable inconsistency — the sale document itself still
    // shows exactly what was promised, for manual reconciliation.
    let sale;
    try {
      sale = await OfflineSale.create({
        items: saleItems,
        discountAmount,
        totalAmount,
        paymentMethod,
        customerMobile: safeCustomerMobile,
        customerName: customerUser?.name || customerName || "",
        customerUser: customerUser?._id || null,
        loyaltyPointsAwarded,
        soldBy: req.user._id,
        soldByMobile: req.user.mobile || "",
        paymentProofImage: req.file ? req.file.path : "",
        createdAt: saleDate,
        enteredAt: new Date(),
        comment: cleanComment(req.body.comment),
      });
    } catch (saleError) {
      await restoreStockForItems(safeItems);
      throw saleError;
    }

    await saveSaleCost(sale._id, safeItems, stockResult.products);

    if (loyaltyPointsAwarded > 0) {
      await awardPosPoints(sale, customerUser._id, loyaltyPointsAwarded, "Earned on in-store purchase");
    }

    await postSafely(syncPosSale, sale._id);

    res.status(201).json({
      success: true,
      message: "Sale recorded",
      sale,
    });
  } catch (error) {
    console.error("Record Offline Sale Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// Aggregation expressions (whole paise) for a credit sale's balance.
const RECEIVED_PAISE = {
  $round: [{ $multiply: [{ $sum: { $ifNull: ["$payments.amount", []] } }, 100] }, 0],
};
const OUTSTANDING_PAISE = {
  $subtract: [{ $round: [{ $multiply: ["$totalAmount", 100] }, 0] }, RECEIVED_PAISE],
};

// GET /api/admin/pos/sales — the full POS sales log/management list, with
// filters and a lightweight report (revenue + payment-method breakdown)
// scoped to whatever filter is currently applied, not the whole table.
export const getOfflineSales = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.max(parseInt(req.query.limit, 10) || 25, 1);

    // Each piece resolved to a definite, validated primitive (or
    // undefined) BEFORE the filter object is built, rather than
    // mutating one shared object across several conditional branches —
    // same "construct fresh from validated values" shape parseSafeItems
    // above already uses, so it's clear no branch can smuggle an
    // unvalidated req.query value through untouched.
    const dateFilter =
      req.query.startDate && req.query.endDate
        ? {
            $gte: istDayStart(req.query.startDate),
            $lte: istDayEnd(req.query.endDate),
          }
        : undefined;

    const paymentMethodFilter = POS_PAYMENT_METHODS.includes(
      req.query.paymentMethod,
    )
      ? req.query.paymentMethod
      : undefined;

    const voidedFilter =
      req.query.status === "voided"
        ? true
        : ["active", "due"].includes(req.query.status)
          ? false
          : undefined;

    // "due": udhaar with money still to come in.
    const dueOnly = req.query.status === "due";

    // Free-text search across customer/staff/product — escaped before
    // it reaches $regex for the same NoSQL-injection/ReDoS reason the
    // visit-log search does (see adminController.js's getVisitLog).
    // typeof-checked first, so a query-string trick like ?q[$ne]=
    // (parsed by Express as an object, not a string) never reaches
    // .replace/.trim at all.
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const searchFilter = q
      ? [
          { customerName: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
          { customerMobile: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
          { soldByMobile: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
          { comment: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
          { "items.productName": { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
        ]
      : undefined;

    const filter = {
      ...(dateFilter && { createdAt: dateFilter }),
      ...(paymentMethodFilter && { paymentMethod: paymentMethodFilter }),
      ...(voidedFilter !== undefined && { voided: voidedFilter }),
      ...(dueOnly && {
        $and: [{ paymentMethod: "Credit" }, { $expr: { $gt: [OUTSTANDING_PAISE, 0] } }],
      }),
      ...(searchFilter && { $or: searchFilter }),
    };

    const [sales, total, summaryAgg, byPaymentMethodAgg] = await Promise.all([
      OfflineSale.find(filter)
        .populate("soldBy", "name")
        .populate("lastEditedBy", "name")
        .populate("voidedBy", "name")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      OfflineSale.countDocuments(filter),

      OfflineSale.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: { $cond: ["$voided", 0, "$totalAmount"] } },
            activeCount: { $sum: { $cond: ["$voided", 0, 1] } },
            voidedCount: { $sum: { $cond: ["$voided", 1, 0] } },
            outstandingPaise: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ["$paymentMethod", "Credit"] }, { $not: ["$voided"] }] },
                  OUTSTANDING_PAISE,
                  0,
                ],
              },
            },
          },
        },
      ]),

      OfflineSale.aggregate([
        { $match: { ...filter, voided: false } },
        {
          $group: {
            _id: "$paymentMethod",
            total: { $sum: "$totalAmount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { total: -1 } },
      ]),
    ]);

    res.status(200).json({
      success: true,
      sales,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      summary: {
        totalRevenue: summaryAgg[0]?.totalRevenue || 0,
        activeCount: summaryAgg[0]?.activeCount || 0,
        voidedCount: summaryAgg[0]?.voidedCount || 0,
        outstanding: (summaryAgg[0]?.outstandingPaise || 0) / 100,
        byPaymentMethod: byPaymentMethodAgg.map((p) => ({
          paymentMethod: p._id,
          total: p.total,
          count: p.count,
        })),
      },
    });
  } catch (error) {
    console.error("Get Offline Sales Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// PUT /api/admin/pos/sales/:id — edits an active sale's items/payment/
// customer details (a mis-scanned quantity, wrong price typed in, wrong
// payment method selected). A voided sale can't be edited — void.js's own
// comment explains why it's kept as a fixed record of what was reversed;
// deleteOfflineSale is the right tool if a voided sale needs to go away
// entirely.
export const updateOfflineSale = async (req, res) => {
  try {
    // Atomic claim, same mechanism voidOfflineSale already uses for its
    // own concurrent-void race — but this also closes the race BETWEEN
    // the two: a void landing after a plain findById+if-check here would
    // let both this function and voidOfflineSale restore the same
    // items' stock and claw back the same loyalty points. Borrowing the
    // `voided` field itself as a short-lived mutex (true for the
    // duration of this edit, flipped back to false on every exit path)
    // means a concurrent void's own atomic claim (`{voided:false}` ->
    // `{voided:true}`) simply fails while an edit is in flight, instead
    // of both operations silently double-applying their stock/loyalty
    // reversal.
    const claimed = await OfflineSale.findOneAndUpdate(
      { _id: req.params.id, voided: false },
      { $set: { voided: true } },
    );

    if (!claimed) {
      const exists = await OfflineSale.exists({ _id: req.params.id });
      if (!exists) {
        return res.status(404).json({ success: false, message: "Sale not found" });
      }
      return res.status(400).json({
        success: false,
        message: "A voided sale can't be edited — delete it instead if it needs to go away.",
      });
    }

    const sale = claimed;
    // Releases the claim on every exit path below (including thrown
    // errors, via the existing outer catch) so a validation failure or
    // unexpected error never leaves a perfectly good sale stuck looking
    // "voided".
    const releaseClaim = () => OfflineSale.updateOne({ _id: sale._id }, { $set: { voided: false } });

    const { paymentMethod, customerMobile, customerName } = req.body;

    // Same NoSQL-injection guard as recordOfflineSale — an object here
    // would otherwise flow straight into the User.findOne query below as
    // a query operator instead of a literal mobile number.
    if (customerMobile !== undefined && typeof customerMobile !== "string") {
      await releaseClaim();
      return res.status(400).json({
        success: false,
        message: "Invalid customer mobile number",
      });
    }

    const { safeItems, error: itemsError } = parseSafeItems(req.body.items);

    if (itemsError) {
      await releaseClaim();
      return res.status(400).json({ success: false, message: itemsError });
    }

    if (!POS_PAYMENT_METHODS.includes(paymentMethod)) {
      await releaseClaim();
      return res.status(400).json({
        success: false,
        message: "Select a valid payment method",
      });
    }

    const customerError = creditCustomerError(paymentMethod, customerName, customerMobile);
    if (customerError) {
      await releaseClaim();
      return res.status(400).json({ success: false, message: customerError });
    }

    if (sale.payments.length > 0 && paymentMethod !== "Credit") {
      await releaseClaim();
      return res.status(400).json({ success: false, message: HAS_PAYMENTS_MESSAGE });
    }

    // Put the sale's ORIGINAL stock back first, then try to reserve for
    // the edited cart. If that fails (someone else has since sold out
    // what this edit now asks for), re-reserve the original items so
    // stock ends up exactly where it started rather than half-changed.
    const originalStockItems = sale.items.map((item) => ({
      productId: item.product,
      quantity: item.quantity,
      size: item.size,
    }));

    await restoreStockForItems(originalStockItems);

    const stockResult = await reserveStockForItems(safeItems);

    if (!stockResult.success) {
      await reserveStockForItems(originalStockItems);

      const failedProduct = await Product.findById(
        stockResult.failedProductId,
      ).select("name stock isActive");

      let message = "One of the items is out of stock";
      if (failedProduct && !failedProduct.isActive) {
        message = `"${failedProduct.name}" is no longer available for sale`;
      } else if (failedProduct) {
        message = `Only ${failedProduct.stock} of "${failedProduct.name}" in stock`;
      }

      await releaseClaim();
      return res.status(400).json({ success: false, message });
    }

    const { saleItems, error: priceError } = buildSaleItems(
      safeItems,
      stockResult.products,
    );

    if (priceError) {
      // Mirrors the stock-reservation-failure rollback just above: undo
      // the new reservation just made, then put the original items back
      // into "reserved" state so stock ends up exactly where it started.
      await restoreStockForItems(safeItems);
      await reserveStockForItems(originalStockItems);
      await releaseClaim();
      return res.status(400).json({ success: false, message: priceError });
    }

    const subtotal = saleItems.reduce((sum, i) => sum + i.subtotal, 0);
    const discountAmount = Math.min(
      Math.max(Number(req.body.discountAmount) || 0, 0),
      subtotal,
    );
    const totalAmount = subtotal - discountAmount;

    if (toPaise(totalAmount) < toPaise(sale.amountReceived)) {
      await restoreStockForItems(safeItems);
      await reserveStockForItems(originalStockItems);
      await releaseClaim();
      return res.status(400).json({
        success: false,
        message: `₹${sale.amountReceived} has already been received on this sale — the total can't be less than that.`,
      });
    }

    // Re-derived immediately before the query, as its own fresh
    // string-or-empty value, rather than relying on the type guard at
    // the top of this function to still visibly hold by the time
    // execution gets here (several awaits/branches earlier) — removes
    // any ambiguity about what value this specific query can ever see.
    const safeCustomerMobile =
      typeof customerMobile === "string" ? customerMobile : "";

    let customerUser = null;
    if (safeCustomerMobile) {
      customerUser = await User.findOne({ mobile: safeCustomerMobile, role: "user" });
    }

    let loyaltyPointsAwarded = 0;
    if (customerUser) {
      const settings = await getLoyaltySettings();
      loyaltyPointsAwarded = pointsEarnedFor(totalAmount, settings.earnRate);
    }

    // Loyalty reconciliation: claw back whatever the OLD version of this
    // sale had awarded (to whichever customer that was — matters if the
    // matched customer changed too), then award fresh points for the new
    // version. One clawback-then-award pair handles every case (same
    // customer's total changed, a different customer now matched, or no
    // customer either time) without trying to diff old vs new. Both, and
    // the new revision number, commit together.
    const nextRevision = (sale.loyaltyRevision || 0) + 1;

    await withOptionalTransaction(async (session) => {
      await reversePosPoints(sale, `Reversed — sale edited (${sale._id})`, session);

      if (loyaltyPointsAwarded > 0) {
        await awardPosPoints(
          { _id: sale._id, loyaltyRevision: nextRevision },
          customerUser._id,
          loyaltyPointsAwarded,
          `Earned — sale edited (${sale._id})`,
          session,
        );
      }

      await OfflineSale.updateOne(
        { _id: sale._id },
        { $set: { loyaltyRevision: nextRevision, loyaltyPointsAwarded } },
        { session },
      );
    });

    sale.loyaltyRevision = nextRevision;
    sale.items = saleItems;
    sale.discountAmount = discountAmount;
    sale.totalAmount = totalAmount;
    sale.paymentMethod = paymentMethod;
    sale.customerMobile = safeCustomerMobile;
    sale.customerName = customerUser?.name || customerName || "";
    sale.customerUser = customerUser?._id || null;
    sale.loyaltyPointsAwarded = loyaltyPointsAwarded;
    if (req.file) sale.paymentProofImage = req.file.path;
    // Left as it is when the form doesn't send one.
    if (req.body.comment !== undefined) sale.comment = cleanComment(req.body.comment);
    sale.lastEditedAt = new Date();
    sale.lastEditedBy = req.user._id;
    sale.editReason =
      typeof req.body.editReason === "string" ? req.body.editReason.trim() : "";
    await sale.save();

    // Releases the claim from the top of this function — the sale was
    // never really voided, `voided: true` was only ever a short-lived
    // mutex against a concurrent void racing this edit. This MUST be an
    // explicit write: `sale` is the document as it was BEFORE the claim
    // (voided: false in memory), so the old `sale.voided = false` was a
    // no-op that Mongoose never saved -- every edited sale stayed
    // `voided: true` in the database (dropped out of revenue, couldn't be
    // edited again, and deleting it skipped the stock restore).
    await releaseClaim();
    await saveSaleCost(sale._id, safeItems, stockResult.products);
    await postSafely(syncPosSale, sale._id);

    res.status(200).json({
      success: true,
      message: "Sale updated",
      sale,
    });
  } catch (error) {
    console.error("Update Offline Sale Error:", error);

    // Best-effort release so an unexpected error mid-edit doesn't leave
    // the sale stuck looking voided — if this update itself fails too,
    // there's nothing further to safely retry from inside an error
    // handler, same as every other catch block in this file.
    try {
      await OfflineSale.updateOne(
        { _id: req.params.id },
        { $set: { voided: false } },
      );
    } catch {
      /* already logged the primary error below; this is a best-effort cleanup */
    }

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// DELETE /api/admin/pos/sales/:id — permanently removes a sale record.
// If it hadn't already been voided, this first performs the exact same
// stock-restore + loyalty-clawback voidOfflineSale does — deleting a
// still-active sale must never silently leave stock/loyalty as if the
// sale still happened, with no record left explaining why either one
// changed.
export const deleteOfflineSale = async (req, res) => {
  try {
    const sale = await OfflineSale.findById(req.params.id);

    if (!sale) {
      return res.status(404).json({ success: false, message: "Sale not found" });
    }

    if (sale.payments.length > 0) {
      return res.status(400).json({ success: false, message: HAS_PAYMENTS_MESSAGE });
    }

    if (!sale.voided) {
      // Atomic claim, same mechanism voidOfflineSale/updateOfflineSale
      // already use — stops a double-click or two open tabs from both
      // restoring stock and clawing back loyalty points for the same
      // sale (deep bug sweep, 2026-10-13: this function had the plain
      // findById + in-memory `if (!sale.voided)` check the other two
      // were deliberately changed away from). The delete itself below
      // stays unconditional either way — only the restore/clawback side
      // effects need to happen at most once.
      const claimed = await OfflineSale.findOneAndUpdate(
        { _id: sale._id, voided: false, "payments.0": { $exists: false } },
        { $set: { voided: true } },
      );

      // A payment recorded between the read above and the claim.
      if (!claimed && (await OfflineSale.exists({ _id: sale._id, "payments.0": { $exists: true } }))) {
        return res.status(400).json({ success: false, message: HAS_PAYMENTS_MESSAGE });
      }

      if (claimed) {
        await restoreStockForItems(
          sale.items.map((item) => ({
            productId: item.product,
            quantity: item.quantity,
            size: item.size,
          })),
        );

        await reversePosPoints(sale, `Reversed — sale deleted (${sale._id})`);
      }
    }

    await OfflineSale.findByIdAndDelete(req.params.id);
    await postSafely(syncPosSale, req.params.id);

    res.status(200).json({
      success: true,
      message: "Sale permanently deleted",
    });
  } catch (error) {
    console.error("Delete Offline Sale Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// POST /api/admin/pos/sales/:id/void — undoes a completed in-store sale
// (mis-scanned item, customer walked away): restores stock and claws back
// any loyalty points awarded, same corrective actions a return already
// performs for an online order. The sale document itself is kept (not
// deleted) with a voided flag, as an audit trail of what happened.
export const voidOfflineSale = async (req, res) => {
  try {
    const sale = await OfflineSale.findById(req.params.id);

    if (!sale) {
      return res.status(404).json({
        success: false,
        message: "Sale not found",
      });
    }

    // Atomic claim — the same double-click/two-tab race stockRestored on
    // ReturnRequest already guards against — stops two concurrent void
    // requests for the same sale from both restoring stock/clawing back
    // points.
    const claimed = await OfflineSale.findOneAndUpdate(
      { _id: sale._id, voided: false, "payments.0": { $exists: false } },
      { $set: { voided: true } },
    );

    if (!claimed) {
      const hasPayments = await OfflineSale.exists({ _id: sale._id, "payments.0": { $exists: true } });
      return res.status(400).json({
        success: false,
        message: hasPayments ? HAS_PAYMENTS_MESSAGE : "This sale has already been voided",
      });
    }

    await restoreStockForItems(
      sale.items.map((item) => ({
        productId: item.product,
        quantity: item.quantity,
        size: item.size,
      })),
    );

    await reversePosPoints(sale, `Reversed for voided in-store sale (${sale._id})`);

    sale.voided = true;
    sale.voidedAt = new Date();
    sale.voidedBy = req.user._id;
    sale.voidReason =
      typeof req.body.reason === "string" ? req.body.reason.trim() : "";
    await sale.save();
    await postSafely(syncPosSale, sale._id);

    res.status(200).json({
      success: true,
      message: "Sale voided — stock restored",
      sale,
    });
  } catch (error) {
    console.error("Void Offline Sale Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// POST /api/admin/pos/sales/:id/payments — money received against a credit
// (udhaar) sale. body: { amount, method, receivedDate?, note?, requestId? }
export const addSalePayment = async (req, res) => {
  try {
    const { method, note, requestId } = req.body || {};
    const amountPaise = toPaise(req.body?.amount);

    if (!Number.isFinite(amountPaise) || amountPaise < 1) {
      return res.status(400).json({ success: false, message: "Enter the amount received" });
    }
    if (!POS_RECEIPT_METHODS.includes(method)) {
      return res.status(400).json({ success: false, message: "Select how the payment was received" });
    }

    const { date: receivedAt, error: dateError } = await parsePastDay(req.body.receivedDate, "Payment date");
    if (dateError) {
      return res.status(400).json({ success: false, message: dateError });
    }

    const current = await OfflineSale.findById(req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Sale not found" });
    }
    if (toIstDateString(receivedAt) < toIstDateString(current.createdAt)) {
      return res.status(400).json({ success: false, message: "Payment date can't be before the sale date" });
    }

    const safeRequestId = typeof requestId === "string" ? requestId.slice(0, 64) : "";
    if (safeRequestId && current.payments.some((p) => p.requestId === safeRequestId)) {
      return res.status(200).json({ success: true, message: "Payment already recorded", sale: current });
    }

    // Balance, void state and duplicate are all re-checked inside this one
    // atomic write, so two payments at once can never exceed what is owed.
    const sale = await OfflineSale.findOneAndUpdate(
      {
        _id: current._id,
        voided: false,
        paymentMethod: "Credit",
        ...(safeRequestId && { "payments.requestId": { $ne: safeRequestId } }),
        $expr: { $gte: [OUTSTANDING_PAISE, amountPaise] },
      },
      {
        $push: {
          payments: {
            amount: amountPaise / 100,
            method,
            receivedAt,
            note: typeof note === "string" ? note.trim().slice(0, 200) : "",
            requestId: safeRequestId,
            recordedBy: req.user._id,
          },
        },
      },
      { returnDocument: "after" },
    );

    if (!sale) {
      const latest = await OfflineSale.findById(current._id);
      if (safeRequestId && latest?.payments.some((p) => p.requestId === safeRequestId)) {
        return res.status(200).json({ success: true, message: "Payment already recorded", sale: latest });
      }

      let message = "This sale can't take a payment right now — refresh and try again";
      if (latest?.paymentMethod !== "Credit") message = "Only a credit (udhaar) sale can take a later payment";
      else if (latest.voided) message = "This sale is voided or being edited — refresh and try again";
      else if (toPaise(latest.outstandingAmount) < amountPaise) {
        message = `Only ₹${latest.outstandingAmount} is outstanding on this sale`;
      }
      return res.status(400).json({ success: false, message });
    }

    await postSafely(syncPosSale, sale._id);

    res.status(201).json({ success: true, message: "Payment recorded", sale });
  } catch (error) {
    console.error("Add Sale Payment Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// DELETE /api/admin/pos/sales/:id/payments/:paymentId — removes a payment
// typed in by mistake; the amount becomes outstanding again.
export const removeSalePayment = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.paymentId)) {
      return res.status(404).json({ success: false, message: "Payment not found" });
    }
    const paymentId = new mongoose.Types.ObjectId(String(req.params.paymentId));

    const sale = await OfflineSale.findOneAndUpdate(
      { _id: req.params.id, voided: false, "payments._id": paymentId },
      { $pull: { payments: { _id: paymentId } } },
      { returnDocument: "after" },
    );

    if (!sale) {
      return res.status(404).json({ success: false, message: "Payment not found" });
    }

    await postSafely(removePosReceipt, paymentId);

    res.status(200).json({ success: true, message: "Payment entry removed", sale });
  } catch (error) {
    console.error("Remove Sale Payment Error:", error);

    res.status(500).json({ success: false, message: "Server Error" });
  }
};

import mongoose from "mongoose";
import Product from "../models/Product.js";
import { istDayStart, istDayEnd } from "../utils/istDate.js";
import NewArrivalsSection from "../models/NewArrivalsSection.js";
import TrendingSection from "../models/TrendingSection.js";
import Order from "../models/Order.js";
import OfflineSale from "../models/OfflineSale.js";
import StockAlert from "../models/StockAlert.js";
import SearchLog from "../models/SearchLog.js";
import User from "../models/User.js";
import Wishlist from "../models/Wishlist.js";
import Review from "../models/Review.js";
import { publicReviewFilter } from "../utils/publicReview.js";
import Question from "../models/Question.js";
import { rankProducts } from "../utils/fuzzySearch.js";
import { sendEmail } from "../config/mailer.js";
import { notifyUser } from "../utils/notify.js";
import { escapeHtml } from "../utils/escapeHtml.js";
import {
  generateProductNumber,
  decodeProductNumber,
} from "../utils/costCipher.js";
import { deleteCloudinaryAssetsByUrl } from "../utils/cloudinaryCleanup.js";
import { withOptionalTransaction, TransactionsUnavailableError } from "../utils/orderTransactions.js";
import { sanitizeProductDescription } from "../utils/sanitizeProductDescription.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { COST_FIELDS } from "../utils/productCostFields.js";
import { AUDIT_SPECS, auditSnapshot, recordAuditChanges } from "../utils/auditChanges.js";

// Cost data / adminRemarks never go to a public route -- see
// utils/productCostFields.js.

// getProducts' page size when a caller opts into pagination (`page` sent)
// without also specifying `limit` — Amazon/Flipkart-style listing density,
// and divides cleanly across the product grid's 2/3/4-column breakpoints.
const DEFAULT_PAGE_SIZE = 24;

// Product has optimisticConcurrency enabled, so a save() against a
// stale copy (someone else saved changes to this product in between
// this request's load and its own save) throws VersionError instead
// of silently overwriting the other change. Surface that as a 409 the
// admin UI can show as "reload and try again", not a generic 500.
const isVersionConflict = (error) => error.name === "VersionError";

const sendVersionConflictResponse = (res) =>
  res.status(409).json({
    success: false,
    message:
      "This product was updated by someone else while you were editing. Please reload and try again.",
  });

const generateSlug = (name) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

// A stockBaseline the edit form sent, or null when it sent none (an older
// admin client, a script) — a whole number >= 0 or it doesn't count.
const parseStockBaseline = (raw) => {
  if (raw === undefined || raw === null || raw === "") return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
};

// Size variants (e.g. Curtains sold as 7x4/9x4, same fabric/quality, each
// with its own price/MRP/stock) arrive as a JSON string in the multipart
// form, same pattern as existingImages/existingVideos below.
const parseVariants = (raw) => {
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const variants = parsed
      .filter((v) => v && String(v.size || "").trim() && v.price !== "" && v.price !== undefined)
      .map((v) => ({
        size: String(v.size).trim(),
        price: Number(v.price) || 0,
        oldPrice: Number(v.oldPrice) || 0,
        stock: Math.max(Number(v.stock) || 0, 0),
        purchasePrice: Math.max(Number(v.purchasePrice) || 0, 0),
        // Edit form only: the stock this row showed when the form was
        // loaded (see updateProduct). Never stored — the schema drops it.
        ...(parseStockBaseline(v.stockBaseline) !== null && {
          stockBaseline: parseStockBaseline(v.stockBaseline),
        }),
      }));

    // Server-side backstop for the same dedup the admin forms now
    // validate client-side -- a direct API call could otherwise still
    // create two rows for the same size (case/whitespace-insensitive),
    // making the second one's stock permanently unreachable dead stock
    // (variant lookups elsewhere always match the FIRST row by size)
    // while still counted in the top-level summed stock (deep bug
    // sweep, 2026-10-19). Keeps the first occurrence of each size, same
    // "first match wins" behavior already relied on elsewhere.
    const seenSizes = new Set();
    return variants.filter((v) => {
      const key = v.size.toLowerCase();
      if (seenSizes.has(key)) return false;
      seenSizes.add(key);
      return true;
    });
  } catch {
    return [];
  }
};

// A selling price must be a real number above ₹0. parseVariants() turns
// anything else into 0 (Number("") || 0, Number("abc") || 0), and the
// schema only says min: 0 — so a typo or an empty box used to save a
// free product that checkout would happily sell (admin audit PI-01).
const isPositivePrice = (value) => {
  if (value === undefined || value === null) return false;
  if (typeof value === "string" && value.trim() === "") return false;
  const number = Number(value);
  return Number.isFinite(number) && number > 0;
};

// Checked on the raw form value, before parseVariants() coerces or drops
// anything: a row with a size but no usable price is an error the admin
// must see, not a size that silently disappears (with its stock) from the
// product. A completely blank row (no size) is still ignored, as before.
// Unparseable JSON is left to parseVariants' existing behaviour.
const variantPriceError = (raw) => {
  if (!raw) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const bad = parsed.find(
    (v) => v && String(v.size || "").trim() && !isPositivePrice(v.price),
  );
  return bad ? `Size "${String(bad.size).trim()}" needs a price above ₹0.` : null;
};

const PRICE_REQUIRED_MESSAGE = "Price must be above ₹0.";

// Accepts either a JSON-array string (multipart form field, matching the
// `variants` convention above) or an already-parsed array (some callers,
// e.g. duplicateProduct, pass the array directly) — always a plain array
// of subcategory id strings, never containing a null/empty entry.
const parseSubcategories = (raw) => {
  if (!raw) return [];

  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((id) => String(id).trim())
    .filter(Boolean);
};

// Was a single regex (/^[^\s@]+@[^\s@]+\.[^\s@]+$/) with 3 quantified
// groups over overlapping character classes -- CodeQL correctly flagged
// this as polynomial-backtracking-prone on adversarial input (e.g. many
// repetitions of "!." right after the "@"), since the engine has to try
// many different ways to split the string across the 3 groups before
// concluding a match/non-match. Splitting on the LAST "@" with a plain
// string op first, then checking each side separately, does the same
// structural validation (has an "@", non-empty/no-whitespace local and
// domain parts, domain has a dot) with no backtracking possible at all.
const isValidEmail = (email) => {
  if (!email || typeof email !== "string" || email.length > 254) return false;
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) return false;
  const localPart = email.slice(0, atIndex);
  const domainPart = email.slice(atIndex + 1);
  if (/\s/.test(localPart) || /\s/.test(domainPart)) return false;
  if (!domainPart.includes(".")) return false;
  if (domainPart.startsWith(".") || domainPart.endsWith(".")) return false;
  return true;
};

const slugify = (text) =>
  (text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

// Emails every unnotified StockAlert subscriber for a product (or, for a
// variant product, specifically the subscribers who asked for THIS
// size), then marks them notified. Fire-and-forget — never blocks the
// caller.
//
// `size` must always be passed for a variant product, and omitted for a
// non-variant one -- StockAlert.size defaults to "" for exactly this
// case, so the two never cross-match. Previously this only ever checked
// the product's TOP-LEVEL (summed-across-sizes) stock, which both
// under- and over-notified for variant products: a size restocking from
// 0 while a SIBLING size already had stock never crossed the summed
// total through zero, so that subscriber was never emailed; and a
// DIFFERENT size restocking from 0 (while the one a subscriber actually
// wanted stayed at 0) crossed the summed total through zero anyway,
// emailing every subscriber of the product regardless of which size
// they asked for (deep bug sweep, 2026-10-19).
export const notifyStockAlertSubscribers = async (product, size) => {
  const alerts = await StockAlert.find({
    product: product._id,
    notified: false,
    size: size || "",
  });

  if (alerts.length === 0) return;

  const slug = product.slug || slugify(product.name);
  const productLink = `${process.env.CLIENT_URL}/product/${product._id}/${slug}`;

  // One batched lookup instead of a per-alert findOne — email is already
  // indexed (User.js, unique) so each individual lookup was cheap, but a
  // popular item with many "notify me" sign-ups could still mean dozens
  // of avoidable round trips on a single restock.
  const subscribers = await User.find({
    email: { $in: alerts.map((alert) => alert.email) },
  }).select("_id email");
  const subscriberIdByEmail = new Map(
    subscribers.map((user) => [user.email, user._id]),
  );

  for (const alert of alerts) {
    // Atomic claim before sending — this function is called from two
    // sites (updateProduct's plain findById-then-save restock path, and
    // restoreStock's atomic $inc path), and either one can itself be
    // double-fired (an admin double-clicking Save while bumping stock
    // from 0, or restoreStock racing with another restoring event for
    // the same product). Without this, both calls would read the same
    // `notified: false` alert before either had flipped it, sending the
    // "back in stock" email (and bell notification) twice to the same
    // subscriber — same shape already fixed for the review-request and
    // abandoned-cart cron senders (deep bug sweep, 2026-10-13).
    const claimed = await StockAlert.findOneAndUpdate(
      { _id: alert._id, notified: false },
      { $set: { notified: true } },
    );

    if (!claimed) continue;

    try {
      await sendEmail({
        meta: { type: "back_in_stock", userId: alert.user?._id ?? alert.user },
        to: alert.email,
        subject: `${product.name} is back in stock!`,
        html: `
          <p>Good news — <strong>${escapeHtml(product.name)}</strong> is back in stock at Mittal Collections.</p>
          <p><a href="${productLink}">Shop it now</a> before it sells out again.</p>
        `,
      });
    } catch (error) {
      console.error(`Stock alert email failed for ${alert.email}:`, error);
      // Release the claim so a genuine send failure (not a concurrent-
      // call race) still gets retried on the next restock of this product.
      await StockAlert.updateOne({ _id: alert._id }, { $set: { notified: false } });
    }

    // In-app notification is independent of email delivery — matches
    // every other notification type in the app (order status, ticket
    // reply, return status all fire notifyUser() regardless of whether
    // the accompanying email succeeds), so a bounced email doesn't
    // silently also cost the customer the bell notification.
    const subscriberId = subscriberIdByEmail.get(alert.email);
    if (subscriberId) {
      notifyUser({
        userId: subscriberId,
        type: "back_in_stock",
        title: `${product.name} is back in stock!`,
        link: `/product/${product._id}/${slug}`,
      });
    }
  }
};

// ============================
// SUBSCRIBE TO BACK-IN-STOCK ALERT (Public)
// ============================
export const subscribeStockAlert = async (req, res) => {
  try {
    const { email, size } = req.body;

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address",
      });
    }

    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    // A size is required for a variant product (and must be one of its
    // real sizes) so notifyStockAlertSubscribers can tell which size
    // this subscriber actually wants -- otherwise a customer who
    // subscribed on the "7x4" page could get emailed when only "9x4"
    // restocks, or never get emailed at all if a SIBLING size already
    // had stock (deep bug sweep, 2026-10-19). Ignored (forced to "") for
    // a non-variant product, same as StockAlert.size's own default.
    const hasVariants = product.variants?.length > 0;
    const normalizedSize = hasVariants ? String(size || "").trim() : "";
    if (hasVariants && !product.variants.some((v) => v.size === normalizedSize)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid size",
      });
    }

    await StockAlert.findOneAndUpdate(
      {
        product: product._id,
        email: email.toLowerCase().trim(),
        size: normalizedSize,
      },
      { notified: false },
      { upsert: true, setDefaultsOnInsert: true },
    );

    res.status(200).json({
      success: true,
      message: "We'll email you when this is back in stock",
    });
  } catch (error) {
    console.error("Subscribe Stock Alert Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET ALL PRODUCTS
// ============================
// Real review stats, not the static Product.rating placeholder
// (defaults to 5 for every product) — same source of truth as the
// product detail page's rating line, batched for a whole list in one
// aggregation instead of a per-product query. Takes lean products.
const withReviewStats = async (products) => {
  if (products.length === 0) return products;
  const reviewStats = await Review.aggregate([
    {
      $match: publicReviewFilter({
        product: { $in: products.map((p) => p._id) },
      }),
    },
    {
      $group: {
        _id: "$product",
        averageRating: { $avg: "$rating" },
        totalReviews: { $sum: 1 },
      },
    },
  ]);
  const statsByProductId = new Map(
    reviewStats.map((s) => [s._id.toString(), s]),
  );
  return products.map((p) => {
    const stats = statsByProductId.get(p._id.toString());
    return {
      ...p,
      averageRating: stats ? stats.averageRating : 0,
      totalReviews: stats ? stats.totalReviews : 0,
    };
  });
};

// Full listing-card shape (same as getProducts): Compare and ProductCard
// read fabric/gsm/description/variants/category from it.
const findCards = (filter) =>
  Product.find(filter)
    .select(COST_FIELDS)
    .populate("category", "name nameHi slug image")
    .populate("subcategories", "name nameHi slug")
    .lean();

const RELATED_LIMIT = 8;
const RELATED_PRICE_BAND = 0.3;
const BATCH_MAX_IDS = 10;

const sizesOf = (p) =>
  new Set(
    [p.size, ...(p.variants || []).map((v) => v.size)]
      .filter((s) => typeof s === "string" && s.trim())
      .map((s) => s.trim().toLowerCase()),
  );

const sameText = (a, b) =>
  typeof a === "string" && typeof b === "string" && a.trim() !== "" &&
  a.trim().toLowerCase() === b.trim().toLowerCase();

// ============================
// GET RELATED PRODUCTS ("You may also like", PDP audit 2026-12-02 PR-1)
// ============================
// Same category, in stock, at most 8, never padded from other
// categories. Ranked: same size (any of this product's sizes), then a
// price within ±30% (a ranking signal, not a filter), then the same
// pattern or colour, then newest.
export const getRelatedProducts = async (req, res) => {
  try {
    const base = await Product.findById(req.params.id)
      .select("category size variants.size price pattern color isActive visibility")
      .lean();
    if (!base || !base.isActive || base.visibility === "offline") {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const candidates = await Product.find({
      _id: { $ne: base._id },
      isActive: true,
      visibility: { $ne: "offline" },
      stock: { $gt: 0 },
      $or: [{ category: base.category }, { additionalCategories: base.category }],
    })
      .select("size variants.size price pattern color createdAt")
      .lean();

    const baseSizes = sizesOf(base);
    // A missing or 0 base price has no meaningful band: skip that signal
    // instead of ranking only other 0-price products first.
    const hasPrice = Number.isFinite(base.price) && base.price > 0;
    const low = base.price * (1 - RELATED_PRICE_BAND);
    const high = base.price * (1 + RELATED_PRICE_BAND);
    const score = (p) => {
      const sizes = sizesOf(p);
      return [
        [...sizes].some((s) => baseSizes.has(s)) ? 1 : 0,
        hasPrice && p.price >= low && p.price <= high ? 1 : 0,
        sameText(p.pattern, base.pattern) || sameText(p.color, base.color) ? 1 : 0,
      ];
    };
    const ranked = candidates
      .map((p) => ({ p, s: score(p) }))
      .sort((a, b) => {
        for (let i = 0; i < a.s.length; i++) {
          if (a.s[i] !== b.s[i]) return b.s[i] - a.s[i];
        }
        const byDate = new Date(b.p.createdAt) - new Date(a.p.createdAt);
        if (byDate) return byDate;
        return a.p._id < b.p._id ? 1 : a.p._id > b.p._id ? -1 : 0;
      })
      .slice(0, RELATED_LIMIT)
      .map(({ p }) => p._id.toString());

    const cards = await findCards({ _id: { $in: ranked } });
    const byId = new Map(cards.map((c) => [c._id.toString(), c]));
    const products = await withReviewStats(ranked.map((id) => byId.get(id)).filter(Boolean));

    res.json({ success: true, count: products.length, products });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// ============================
// GET PRODUCTS BY IDS (Recently Viewed, one call instead of one per id)
// ============================
// Returns active, online products in the requested order. Out-of-stock
// products are kept, as the single product page shows them too. Unknown,
// hidden and malformed ids are skipped.
export const getProductsByIds = async (req, res) => {
  try {
    const { ids } = req.query;
    if (typeof ids !== "string" || !ids.trim()) {
      return res.status(400).json({ success: false, message: "ids is required" });
    }
    const requested = ids.split(",").map((s) => s.trim()).filter(Boolean);
    if (requested.length > BATCH_MAX_IDS) {
      return res.status(400).json({
        success: false,
        message: `At most ${BATCH_MAX_IDS} ids`,
      });
    }
    const valid = [...new Set(requested.filter((id) => mongoose.Types.ObjectId.isValid(id)))]
      .map((id) => new mongoose.Types.ObjectId(id));

    const cards = valid.length
      ? await findCards({ _id: { $in: valid }, isActive: true, visibility: { $ne: "offline" } })
      : [];
    const byId = new Map(cards.map((c) => [c._id.toString(), c]));
    const products = await withReviewStats(
      valid.map((id) => byId.get(id.toString())).filter(Boolean),
    );

    res.json({ success: true, count: products.length, products });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const getProducts = async (req, res) => {
  try {
    const filter = {
      isActive: true,
      visibility: { $ne: "offline" },
      // A one-off/discontinued product (willRestock: false) disappears
      // entirely once it sells out — everything else stays listed (see
      // the stable re-sort below, which pushes it to the end instead).
      $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
    };

    const { search, category, subcategory, maxPrice, minPrice, sortBy } =
      req.query;

    // typeof guards: a bracket-shaped query param (e.g. ?category[$ne]=null)
    // parses to an object under Express's default query parser, not a
    // string — `.trim()` would throw, and an object reaching a query
    // filter below would be a Mongo operator-injection risk.
    if (typeof category === "string" && category.trim()) {
      const categoryId = category.trim();
      // filter.$or is already taken by the stock/willRestock condition
      // above — can't reuse the key here, that would silently replace it
      // instead of adding a second condition. $and keeps both.
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ category: categoryId }, { additionalCategories: categoryId }] },
      ];
    }
    if (typeof subcategory === "string" && subcategory.trim()) {
      filter.subcategories = subcategory.trim();
    }
    if (maxPrice && !Number.isNaN(Number(maxPrice))) {
      filter.price = { ...filter.price, $lte: Number(maxPrice) };
    }
    if (minPrice && !Number.isNaN(Number(minPrice))) {
      filter.price = { ...filter.price, $gte: Number(minPrice) };
    }

    // `_id` as a secondary key (alongside the `createdAt` used below for
    // the human-facing sorts) guarantees a deterministic order even when
    // several products share the same createdAt — e.g. a CSV bulk import
    // (AdminBulkImport.jsx) that creates many products in a tight loop.
    // Without it, PriceRangePage's infinite-scroll grid (useInfiniteProducts.js)
    // re-runs this whole query per page and ties with no stable order can
    // surface the same product on two pages, or skip one — found in the
    // 2026-10-13 sitewide ordering audit.
    let products = await Product.find(filter)
      .select(COST_FIELDS)
      .populate("category", "name nameHi slug image")
      .populate("subcategories", "name nameHi slug")
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    const hasSearch = typeof search === "string" && search.trim();
    if (hasSearch) {
      products = rankProducts(search.trim(), products);

      // Fire-and-forget — never let logging slow down or break a search.
      SearchLog.create({
        query: search.trim(),
        resultCount: products.length,
      }).catch((error) => console.error("Search Log Error:", error));
    }

    // Array.prototype.sort is stable, but that only helps if ties break
    // the same way every time — comparing by `_id` (always unique, and
    // monotonic with creation order) as a tiebreaker does that, same
    // reasoning as the Mongo-level `_id` secondary sort above.
    const byIdDesc = (a, b) => (a._id < b._id ? 1 : a._id > b._id ? -1 : 0);
    if (sortBy === "price_asc") {
      products = [...products].sort((a, b) => a.price - b.price || byIdDesc(a, b));
    } else if (sortBy === "price_desc") {
      products = [...products].sort((a, b) => b.price - a.price || byIdDesc(a, b));
    } else if (sortBy === "newest" || (!hasSearch && !sortBy)) {
      products = [...products].sort(
        (a, b) => new Date(b.createdAt) - new Date(a.createdAt) || byIdDesc(a, b),
      );
    }

    // Stable final pass — an out-of-stock-but-restockable product stays
    // in the results (for its "Notify Me" alert + SEO) but always sinks
    // to the end, regardless of whatever sort was applied above.
    products = [...products].sort(
      (a, b) => Number(b.stock > 0) - Number(a.stock > 0),
    );

    // limit/page are applied last, after every sort pass above, so a
    // trimmed response still gets the correctly-ordered slice rather than
    // an arbitrary DB-order one.
    //
    // Pagination is opt-in via `page` specifically (not just `limit`) so
    // every existing caller that doesn't send it — search, admin tools,
    // CategoryPage, and PriceRangePage before this — keeps getting every
    // matching product back, unchanged. Only a caller built against the
    // new page param (PriceRangePage's infinite-scroll grid, for now —
    // CategoryPage's client-side facet filters need their own filtering
    // moved server-side first, since they currently assume every matching
    // product is already in memory to filter/count against) gets a
    // trimmed page + the metadata below to drive it.
    const totalCount = products.length;
    const parsedLimit = parseInt(req.query.limit, 10);
    const requestedPage = parseInt(req.query.page, 10);
    const isPaginated = Number.isInteger(requestedPage) && requestedPage > 0;
    const pageSize = parsedLimit > 0 ? parsedLimit : DEFAULT_PAGE_SIZE;

    if (isPaginated) {
      const start = (requestedPage - 1) * pageSize;
      products = products.slice(start, start + pageSize);
    } else if (parsedLimit > 0) {
      products = products.slice(0, parsedLimit);
    }

    products = await withReviewStats(products);

    res.status(200).json({
      success: true,
      count: products.length,
      ...(isPaginated && {
        totalCount,
        page: requestedPage,
        limit: pageSize,
        hasMore: requestedPage * pageSize < totalCount,
      }),
      products,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET SEARCH SUGGESTIONS (autocomplete)
// ============================
export const getSearchSuggestions = async (req, res) => {
  try {
    const { q, category } = req.query;

    // typeof guards: a bracket-shaped query param parses to an object,
    // not a string — `.trim()` would throw.
    if (typeof q !== "string" || !q.trim()) {
      return res.status(200).json({ success: true, products: [] });
    }

    const filter = {
      isActive: true,
      visibility: { $ne: "offline" },
      $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
    };

    if (typeof category === "string" && category.trim()) {
      const categoryId = category.trim();
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ category: categoryId }, { additionalCategories: categoryId }] },
      ];
    }

    // nameHi: the header shows Hindi suggestions via t(name, nameHi)
    const products = await Product.find(filter).select(
      "name nameHi slug price image",
    );

    const ranked = rankProducts(q.trim(), products).slice(0, 6);

    res.status(200).json({
      success: true,
      products: ranked,
    });
  } catch (error) {
    console.error("Get Search Suggestions Error:", error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET ALL PRODUCTS (Admin — includes inactive, paginated)
// ============================
export const getAllProductsAdmin = async (req, res) => {
  try {
    const filter = {};

    const { search, category, subcategory, stockStatus, dateFrom, dateTo } =
      req.query;

    // typeof guards: a bracket-shaped query param parses to an object,
    // not a string — `.trim()` would throw.
    if (typeof search === "string" && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), "i");
      filter.$or = [{ name: regex }, { description: regex }];
    }

    if (typeof category === "string" && category.trim()) {
      const categoryId = category.trim();
      // filter.$or may already be taken by the search condition above —
      // $and keeps both instead of one silently replacing the other.
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ category: categoryId }, { additionalCategories: categoryId }] },
      ];
    }
    if (typeof subcategory === "string" && subcategory.trim()) {
      filter.subcategories = subcategory.trim();
    }

    if (stockStatus === "inStock") {
      filter.stock = { $gt: 0 };
    } else if (stockStatus === "outOfStock") {
      filter.stock = { $lte: 0 };
    }

    if (dateFrom || dateTo) {
      filter.purchaseDate = {};
      if (dateFrom) filter.purchaseDate.$gte = istDayStart(dateFrom);
      if (dateTo) filter.purchaseDate.$lte = istDayEnd(dateTo);
    }

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.max(parseInt(req.query.limit, 10) || 25, 1);

    const allowedSortFields = [
      "name",
      "price",
      "stock",
      "createdAt",
      "featured",
      "isReturnable",
      "isTrending",
      "restockAlertEnabled",
      "willRestock",
      "categoryName",
    ];
    const sortBy = allowedSortFields.includes(req.query.sortBy)
      ? req.query.sortBy
      : "createdAt";
    const sortOrder = req.query.sortOrder === "asc" ? 1 : -1;

    const total = await Product.countDocuments(filter);

    let products;

    if (sortBy === "categoryName") {
      // category is a reference, so sorting by its name needs an actual
      // join — a plain .sort() would just order by the raw ObjectId.
      const raw = await Product.aggregate([
        { $match: filter },
        {
          $lookup: {
            from: "categories",
            localField: "category",
            foreignField: "_id",
            as: "categoryDoc",
          },
        },
        { $unwind: { path: "$categoryDoc", preserveNullAndEmptyArrays: true } },
        { $sort: { "categoryDoc.name": sortOrder } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]);

      products = await Product.populate(raw, [
        { path: "category", select: "name slug image" },
        { path: "subcategories", select: "name slug" },
      ]);
    } else {
      products = await Product.find(filter)
        .populate("category", "name nameHi slug image")
        .populate("subcategories", "name nameHi slug")
        .sort({ [sortBy]: sortOrder })
        .skip((page - 1) * limit)
        .limit(limit);
    }

    const productsWithNumber = products.map((product) => {
      const obj =
        typeof product.toObject === "function" ? product.toObject() : product;

      return {
        ...obj,
        productNumber: generateProductNumber({
          purchaseDate: obj.purchaseDate,
          purchasePrice: obj.purchasePrice,
          productId: obj._id,
        }),
      };
    });

    res.status(200).json({
      success: true,
      products: productsWithNumber,
      total,
      page,
      limit,
      pages: Math.max(Math.ceil(total / limit), 1),
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET SINGLE PRODUCT (Admin — full doc incl. cost fields, for Edit page)
// ============================
export const getProductByIdAdmin = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .populate("category", "name nameHi slug image")
      .populate("subcategories", "name nameHi slug");

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.json({
      success: true,
      product: {
        ...product.toObject(),
        productNumber: generateProductNumber({
          purchaseDate: product.purchaseDate,
          purchasePrice: product.purchasePrice,
          productId: product._id,
        }),
      },
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// DUPLICATE PRODUCT (Admin) — copies everything except images, so the
// admin can reuse a product as a starting point and just upload fresh
// photos on the Edit page afterwards. Inactive until they do.
// ============================
export const duplicateProduct = async (req, res) => {
  try {
    const source = await Product.findById(req.params.id);

    if (!source) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const name = `${source.name} (Copy)`;

    const duplicate = await Product.create({
      name,
      slug: generateSlug(`${name}-${Date.now()}`),
      description: source.description,
      price: source.price,
      oldPrice: source.oldPrice,
      category: source.category,
      subcategories: [...source.subcategories],
      additionalCategories: [...(source.additionalCategories || [])],
      stock: source.stock,
      variants: source.variants,

      fabric: source.fabric,
      fabricHi: source.fabricHi,
      color: source.color,
      pattern: source.pattern,
      size: source.size,
      gsm: source.gsm,
      gsmHi: source.gsmHi,
      washCare: source.washCare,
      washCareHi: source.washCareHi,
      brand: source.brand,
      brandHi: source.brandHi,
      countryOfOrigin: source.countryOfOrigin,
      countryOfOriginHi: source.countryOfOriginHi,
      whatsIncluded: source.whatsIncluded,
      colorVariesNote: source.colorVariesNote,
      colorVariesNoteHi: source.colorVariesNoteHi,
      localDeliveryOnly: source.localDeliveryOnly,

      featured: false,
      isTrending: false,
      trendingRank: 0,
      showInNewArrivals: source.showInNewArrivals,
      isGiftingItem: source.isGiftingItem,
      willRestock: source.willRestock,
      isActive: false,

      isReturnable: source.isReturnable,
      returnPeriodDays: source.returnPeriodDays,

      restockAlertEnabled: source.restockAlertEnabled,
      restockAlertQuantity: source.restockAlertQuantity,

      purchasePrice: source.purchasePrice,
      miscExpenses: source.miscExpenses,
      purchaseDate: source.purchaseDate,

      image: "",
      images: [],
      videos: [],
    });

    res.status(201).json({
      success: true,
      message: "Product duplicated — add images and activate it on the Edit page",
      product: duplicate,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Unable to duplicate product",
    });
  }
};

// ============================
// DECODE A LABEL'S PRODUCT NUMBER (Admin) — reverse lookup for a staff
// member reading a printed label back into month/year + cost.
// ============================
export const decodeProductNumberController = async (req, res) => {
  try {
    const decoded = decodeProductNumber(req.query.number);

    if (!decoded) {
      return res.status(400).json({
        success: false,
        message: "Not a recognisable product number",
      });
    }

    res.json({ success: true, decoded });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// Trending order: products an admin gave an explicit trendingRank (> 0)
// come first, 1 -> n; everything else (rank 0, the form's default) follows
// in the same order as before. A single sort on trendingRank put every
// unranked 0 ahead of rank 1, so a ranked pick could never reach the front.
const findTrendingProducts = async (filter, limit) => {
  const find = (rankFilter, count) =>
    Product.find({ ...filter, trendingRank: rankFilter })
      .select(COST_FIELDS)
      .populate("category", "name nameHi slug image")
      .populate("subcategories", "name nameHi slug")
      .sort({ trendingRank: 1, updatedAt: -1 })
      .limit(count);

  const ranked = await find({ $gt: 0 }, limit);
  if (ranked.length >= limit) return ranked;
  const unranked = await find({ $not: { $gt: 0 } }, limit - ranked.length);
  return [...ranked, ...unranked];
};

// ============================
// GET TRENDING PRODUCTS (Public)
// ============================
export const getTrendingProducts = async (req, res) => {
  try {
    const limit = Math.max(parseInt(req.query.limit, 10) || 10, 1);

    const products = await findTrendingProducts(
      {
        isActive: true,
        isTrending: true,
        visibility: { $ne: "offline" },
        $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
      },
      limit,
    );

    const lastUpdated = products.length
      ? products.reduce(
          (latest, product) =>
            product.updatedAt > latest ? product.updatedAt : latest,
          products[0].updatedAt,
        )
      : null;

    res.status(200).json({
      success: true,
      products,
      lastUpdated,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET TRENDING PRODUCTS BY CATEGORY (Public) — which categories get a
// "Top Trending" section, and in what order, comes from the admin-curated
// TrendingSection list (mirrors NewArrivalsSection). Which products show
// inside each section still comes from the existing per-product
// isTrending/trendingRank fields set on the product's own Edit page.
// ============================
export const getTrendingProductsByCategory = async (req, res) => {
  try {
    const perCategoryLimit = Math.max(parseInt(req.query.limit, 10) || 10, 1);

    const configuredSections = await TrendingSection.find({ isActive: true })
      .populate("category", "name nameHi slug isActive")
      .sort({ displayOrder: 1, createdAt: 1 });

    const sections = await Promise.all(
      configuredSections
        .filter((section) => section.category?.isActive)
        .map(async (section) => {
          const products = await findTrendingProducts(
            {
              isActive: true,
              $and: [
                {
                  $or: [
                    { category: section.category._id },
                    { additionalCategories: section.category._id },
                  ],
                },
              ],
              isTrending: true,
              visibility: { $ne: "offline" },
              $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
            },
            perCategoryLimit,
          );

          return {
            category: {
              _id: section.category._id,
              name: section.category.name,
              nameHi: section.category.nameHi,
              slug: section.category.slug,
            },
            products,
          };
        }),
    );

    const populatedSections = sections.filter((s) => s.products.length > 0);

    const allTrendingProducts = populatedSections.flatMap((s) => s.products);
    const lastUpdated = allTrendingProducts.length
      ? allTrendingProducts.reduce(
          (latest, product) =>
            product.updatedAt > latest ? product.updatedAt : latest,
          allTrendingProducts[0].updatedAt,
        )
      : null;

    res.status(200).json({
      success: true,
      sections: populatedSections,
      lastUpdated,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET NEW ARRIVAL PRODUCTS (Public) — newest products, excluding any
// specific ones an admin has opted out via showInNewArrivals.
// ============================
export const getNewArrivalProducts = async (req, res) => {
  try {
    const limit = Math.max(parseInt(req.query.limit, 10) || 8, 1);

    const products = await Product.find({
      isActive: true,
      // Older products predate this field and have no value stored in the
      // database at all — only $ne: false (not a strict true check) also
      // matches those, so they keep showing up as before.
      showInNewArrivals: { $ne: false },
      visibility: { $ne: "offline" },
      $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
    })
      .select(COST_FIELDS)
      .populate("category", "name nameHi slug image")
      .populate("subcategories", "name nameHi slug")
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit);

    res.status(200).json({
      success: true,
      products,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET GIFTING PRODUCTS BY CATEGORY (Public) — products an admin has
// opted in via isGiftingItem, grouped by whichever category each one
// actually belongs to. Unlike getNewArrivalsByCategory, there's no
// admin-curated NewArrivalsSection-style opt-in per category here —
// gifting items are already an explicit opt-in on the product itself,
// so a category's section simply exists whenever it has >=1 qualifying
// gifting product, grouped dynamically rather than pre-configured.
// ============================
export const getGiftingProductsByCategory = async (req, res) => {
  try {
    const perCategoryLimit = Math.max(
      parseInt(req.query.limit, 10) || 8,
      1,
    );

    const products = await Product.find({
      isActive: true,
      isGiftingItem: true,
      visibility: { $ne: "offline" },
      $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
    })
      .select(COST_FIELDS)
      .populate("category", "name nameHi slug isActive")
      .populate("subcategories", "name nameHi slug")
      .sort({ createdAt: -1 });

    const sectionsByCategory = new Map();

    for (const product of products) {
      // A product's category could have been deactivated without the
      // reference being cleaned up — skip rather than show a section
      // for a category that no longer resolves anywhere on the site.
      if (!product.category?.isActive) continue;

      const categoryId = product.category._id.toString();

      if (!sectionsByCategory.has(categoryId)) {
        sectionsByCategory.set(categoryId, {
          category: {
            _id: product.category._id,
            name: product.category.name,
            nameHi: product.category.nameHi,
            slug: product.category.slug,
          },
          products: [],
        });
      }

      const section = sectionsByCategory.get(categoryId);
      if (section.products.length < perCategoryLimit) {
        section.products.push(product);
      }
    }

    res.status(200).json({
      success: true,
      sections: Array.from(sectionsByCategory.values()),
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET NEW ARRIVALS BY CATEGORY (Public) — one "New Arrivals" section per
// admin-opted-in category, each showing only that category's newest
// products. Powers the homepage's category-wise New Arrivals sections
// (replaces the old single site-wide section).
// ============================
export const getNewArrivalsByCategory = async (req, res) => {
  try {
    const perCategoryLimit = Math.max(
      parseInt(req.query.limit, 10) || 8,
      1,
    );

    const configuredSections = await NewArrivalsSection.find({
      isActive: true,
    })
      .populate("category", "name nameHi slug isActive")
      .sort({ displayOrder: 1, createdAt: 1 });

    const sections = await Promise.all(
      configuredSections
        // A category itself could have been deactivated (or its section
        // deleted from under it) without the reference being cleaned up —
        // skip rather than crash on a null/inactive category.
        .filter((section) => section.category?.isActive)
        .map(async (section) => {
          const products = await Product.find({
            isActive: true,
            $and: [
              {
                $or: [
                  { category: section.category._id },
                  { additionalCategories: section.category._id },
                ],
              },
            ],
            showInNewArrivals: { $ne: false },
            visibility: { $ne: "offline" },
            $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
          })
            .select(COST_FIELDS)
            .populate("category", "name nameHi slug image")
            .populate("subcategories", "name nameHi slug")
            .sort({ createdAt: -1, _id: -1 })
            .limit(perCategoryLimit);

          return {
            category: {
              _id: section.category._id,
              name: section.category.name,
              nameHi: section.category.nameHi,
              slug: section.category.slug,
            },
            products,
          };
        }),
    );

    res.status(200).json({
      success: true,
      // A category with zero currently-qualifying products would just be
      // an empty heading — skip it rather than showing nothing under a
      // section title.
      sections: sections.filter((section) => section.products.length > 0),
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET BEST SELLERS (Public) — ranked by actual units sold, not a
// manually curated list like "trending".
// ============================
const BEST_SELLER_WINDOW_DAYS = 90;
const BEST_SELLER_MIN_UNITS = 3;

export const getBestSellers = async (req, res) => {
  try {
    const limit = Math.max(parseInt(req.query.limit, 10) || 10, 1);

    // Only money actually received counts as a sale (merchandising audit
    // Phase 0): a paid online order, or a COD order once delivered --
    // never an unpaid or undelivered order, never a cancelled one. Recent
    // sales only, and a product needs a minimum number of units, so one
    // order can't make a "best seller".
    const salesByProduct = await Order.aggregate([
      {
        $match: {
          orderStatus: { $ne: "Cancelled" },
          createdAt: { $gte: new Date(Date.now() - BEST_SELLER_WINDOW_DAYS * 24 * 60 * 60 * 1000) },
          $or: [{ isPaid: true }, { paymentMethod: "COD", orderStatus: "Delivered" }],
        },
      },
      { $unwind: "$orderItems" },
      {
        $group: {
          _id: "$orderItems.product",
          totalSold: { $sum: "$orderItems.quantity" },
        },
      },
      { $match: { totalSold: { $gte: BEST_SELLER_MIN_UNITS } } },
      { $sort: { totalSold: -1 } },
      { $limit: limit * 2 }, // headroom for any inactive products filtered out below
    ]);

    const productIds = salesByProduct.map((entry) => entry._id);

    const products = await Product.find({
      _id: { $in: productIds },
      isActive: true,
      visibility: { $ne: "offline" },
      $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
    })
      .select(COST_FIELDS)
      .populate("category", "name nameHi slug image")
      .populate("subcategories", "name nameHi slug");

    const soldCountById = new Map(
      salesByProduct.map((entry) => [entry._id.toString(), entry.totalSold]),
    );

    const bestSellers = products
      .sort(
        (a, b) =>
          (soldCountById.get(b._id.toString()) || 0) -
          (soldCountById.get(a._id.toString()) || 0),
      )
      .slice(0, limit);

    res.status(200).json({
      success: true,
      products: bestSellers,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET BIG SAVINGS / CLEARANCE PRODUCTS — grouped by category, no admin
// curation needed. Any category with at least one product discounted
// 35%+ off MRP gets its own section, ordered by how many discounted
// items that category actually has (most first) — not admin-managed,
// unlike New Arrivals sections.
// ============================
const BIG_SAVINGS_MIN_DISCOUNT_PERCENT = 35;

export const getBigSavingsProducts = async (req, res) => {
  try {
    const perCategoryLimit = Math.max(parseInt(req.query.limit, 10) || 8, 1);

    const candidates = await Product.aggregate([
      {
        $match: {
          isActive: true,
          visibility: { $ne: "offline" },
          // A discount is only real against a verified printed MRP.
          mrpVerified: true,
          oldPrice: { $gt: 0 },
        },
      },
      {
        $addFields: {
          discountPercent: {
            $multiply: [
              {
                $divide: [
                  { $subtract: ["$oldPrice", "$price"] },
                  "$oldPrice",
                ],
              },
              100,
            ],
          },
        },
      },
      { $match: { discountPercent: { $gte: BIG_SAVINGS_MIN_DISCOUNT_PERCENT } } },
      { $sort: { discountPercent: -1 } },
      { $limit: 500 }, // safety cap, not a per-category limit
      { $project: { _id: 1, discountPercent: 1 } },
    ]);

    const productIds = candidates.map((entry) => entry._id);

    const products = await Product.find({
      _id: { $in: productIds },
      $or: [{ stock: { $gt: 0 } }, { willRestock: { $ne: false } }],
    })
      .select(COST_FIELDS)
      .populate("category", "name nameHi slug image isActive")
      .populate("additionalCategories", "name nameHi slug image isActive")
      .populate("subcategories", "name nameHi slug");

    const discountById = new Map(
      candidates.map((entry) => [entry._id.toString(), entry.discountPercent]),
    );

    const byCategory = new Map();

    for (const product of products) {
      // A gifting-tagged (or otherwise multi-category) product's discount
      // should surface under every active category it belongs to, not just
      // its primary one — mirrors getNewArrivalsByCategory's isActive skip
      // for each candidate category.
      const candidateCategories = [
        product.category,
        ...(product.additionalCategories || []),
      ].filter((c) => c && c.isActive);

      for (const category of candidateCategories) {
        const key = category._id.toString();

        if (!byCategory.has(key)) {
          byCategory.set(key, { category, products: [] });
        }

        byCategory.get(key).products.push(product);
      }
    }

    const sections = [...byCategory.values()]
      .map(({ category, products: categoryProducts }) => {
        const sorted = categoryProducts.sort(
          (a, b) =>
            (discountById.get(b._id.toString()) || 0) -
            (discountById.get(a._id.toString()) || 0),
        );

        return {
          category: {
            _id: category._id,
            name: category.name,
            nameHi: category.nameHi,
            slug: category.slug,
          },
          totalCount: sorted.length,
          products: sorted.slice(0, perCategoryLimit),
        };
      })
      // Category with the most discounted items shows first.
      .sort((a, b) => b.totalCount - a.totalCount)
      .map(({ totalCount, ...section }) => section);

    res.status(200).json({
      success: true,
      sections,
      minDiscountPercent: BIG_SAVINGS_MIN_DISCOUNT_PERCENT,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// GET SINGLE PRODUCT
// ============================
export const getProductById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .select(COST_FIELDS)
      .populate("category", "name nameHi slug image")
      .populate("subcategories", "name nameHi slug");

    if (!product || !product.isActive || product.visibility === "offline") {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.json({
      success: true,
      product,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

// ============================
// ADD PRODUCT
// ============================
export const addProduct = async (req, res) => {
  // Declared outside the try block (and assigned, not re-declared,
  // inside it) so the catch block below can still reach whatever was
  // already uploaded to Cloudinary if Product.create() fails partway.
  let images = [];
  let videos = [];

  try {
    const {
      name,
      description,
      nameHi,
      descriptionHi,
      price,
      oldPrice,
      category,
      stock,
      featured,
      isActive,
      isTrending,
      trendingRank,
      showInNewArrivals,
      isGiftingItem,
      willRestock,
      mainImageIndex,
      fabric,
      fabricHi,
      color,
      pattern,
      size,
      gsm,
      gsmHi,
      washCare,
      washCareHi,
      brand,
      brandHi,
      countryOfOrigin,
      countryOfOriginHi,
      whatsIncluded,
      colorVariesNote,
      colorVariesNoteHi,
      localDeliveryOnly,
      adminRemarks,
      isReturnable,
      returnPeriodDays,
      restockAlertEnabled,
      restockAlertQuantity,
      purchasePrice,
      miscExpenses,
      purchaseDate,
      visibility,
    } = req.body;

    images = (req.files?.images || []).map((file) => file.path);
    videos = (req.files?.videos || []).map((file) => file.path);

    // Price first: nothing about this product is worth saving at ₹0, and
    // the media already uploaded for it must not be left behind.
    const priceError =
      variantPriceError(req.body.variants) ||
      (parseVariants(req.body.variants).length === 0 && !isPositivePrice(price)
        ? PRICE_REQUIRED_MESSAGE
        : null);
    if (priceError) {
      await deleteCloudinaryAssetsByUrl([...images, ...videos]);
      return res.status(400).json({ success: false, message: priceError });
    }

    if (images.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one product image is required",
      });
    }

    const mainIndex = Math.min(
      Math.max(parseInt(mainImageIndex, 10) || 0, 0),
      images.length - 1,
    );

    const variants = parseVariants(req.body.variants);
    const hasVariants = variants.length > 0;

    const product = await Product.create({
      name,
      slug: generateSlug(name),
      description: sanitizeProductDescription(description),
      nameHi: nameHi || "",
      descriptionHi: sanitizeProductDescription(descriptionHi),
      // Once variants exist, the top-level price/oldPrice/stock are
      // derived from them (first variant's price, summed stock) rather
      // than trusting whatever was separately sent for those fields —
      // see the variants schema comment in Product.js.
      price: hasVariants ? variants[0].price : price,
      oldPrice: hasVariants ? variants[0].oldPrice : oldPrice,
      mrpVerified: req.body.mrpVerified === "true",
      category,
      subcategories: parseSubcategories(req.body.subcategories),
      additionalCategories: parseSubcategories(req.body.additionalCategories),
      stock: hasVariants
        ? variants.reduce((sum, v) => sum + v.stock, 0)
        : stock,
      variants,
      featured: featured === "true",
      isActive: isActive === "true",
      isTrending: isTrending === "true",
      trendingRank: trendingRank || 0,
      showInNewArrivals:
        showInNewArrivals === undefined ? true : showInNewArrivals === "true",
      isGiftingItem: isGiftingItem === "true",
      willRestock: willRestock === undefined ? true : willRestock === "true",
      visibility: ["both", "online", "offline"].includes(visibility)
        ? visibility
        : "both",

      fabric: fabric || "",
      fabricHi: fabricHi || "",
      color: color || "",
      pattern: pattern || "",
      size: size || "",
      gsm: gsm || "",
      gsmHi: gsmHi || "",
      washCare: washCare || "",
      washCareHi: washCareHi || "",
      brand: brand || "",
      brandHi: brandHi || "",
      countryOfOrigin: countryOfOrigin || "",
      countryOfOriginHi: countryOfOriginHi || "",
      whatsIncluded: whatsIncluded || "",
      colorVariesNote: colorVariesNote || "",
      colorVariesNoteHi: colorVariesNoteHi || "",
      localDeliveryOnly: localDeliveryOnly === "true",
      adminRemarks: adminRemarks || "",
      adminRemarksUpdatedAt: adminRemarks ? new Date() : null,

      isReturnable: isReturnable === undefined ? true : isReturnable === "true",
      returnPeriodDays: returnPeriodDays || 0,

      restockAlertEnabled: restockAlertEnabled === "true",
      restockAlertQuantity: restockAlertQuantity || 0,

      purchasePrice: hasVariants ? variants[0].purchasePrice : purchasePrice || 0,
      miscExpenses: miscExpenses || 0,
      purchaseDate: purchaseDate || Date.now(),

      image: images[mainIndex],
      images,
      videos,
    });

    res.status(201).json({
      success: true,
      message: "Product added successfully",
      product,
    });
  } catch (error) {
    console.error(error);

    // imageOptimizer already uploaded every image/video to Cloudinary
    // before this handler ever ran (multer uses memoryStorage — the
    // optimizer middleware IS the upload step). If Product.create()
    // fails here (a validation error, a DB hiccup), those uploads would
    // otherwise sit orphaned in Cloudinary forever — most reachable via
    // AdminBulkImport.jsx, which calls this once per CSV row in a loop.
    await deleteCloudinaryAssetsByUrl([...(images || []), ...(videos || [])]);

    res.status(500).json({
      success: false,
      message: "Unable to add product",
    });
  }
};

// ============================
// UPDATE PRODUCT
// ============================
export const updateProduct = async (req, res) => {
  // Declared outside the try block (and assigned, not re-declared,
  // inside it) so BOTH the version-conflict early return below AND the
  // catch block can reach whatever imageOptimizer already uploaded to
  // Cloudinary before this handler ran -- same pattern addProduct
  // already uses. This function never had that: a 409 on an edit that
  // included new photos (the exact "stale form" scenario the version
  // check exists to catch) orphaned those uploads immediately and
  // deterministically, every time, and a save() failure after they were
  // read (declared inside the try) couldn't reach them either (deep bug
  // sweep, 2026-10-20).
  let newImages = [];
  let newVideos = [];

  try {
    newImages = (req.files?.images || []).map((file) => file.path);
    newVideos = (req.files?.videos || []).map((file) => file.path);

    // Load, edit and save inside one transaction. Orders, POS sales,
    // cancellations and returns change stock with a plain $inc between
    // this read and its save; in a transaction that makes the save hit a
    // write conflict, and withTransaction re-runs this with the fresh
    // stock instead of writing the stale value over the sale. It may run
    // more than once, so it only does database work -- uploads clean-up,
    // emails and the response all happen after it.
    const edit = await withOptionalTransaction(async (session) => {
      const product = await Product.findById(req.params.id).session(session);

      if (!product) return { notFound: true };

      // The admin's form was loaded from a specific version of this product;
      // if someone else has saved changes since then, this submission is
      // working from stale data and would silently overwrite their edit
      // with a full-form replace (schema-level optimisticConcurrency below
      // only catches two saves racing at the same instant — this catches
      // the far more common case of a form left open across someone else's
      // edit). Only enforced when the client actually sends a version.
      if (
        req.body.version !== undefined &&
        Number(req.body.version) !== product.__v
      ) {
        return { versionConflict: true };
      }

      // Audit "before" for THIS attempt only (PR-9b1): a retried attempt
      // re-reads the product and takes its own snapshot, so the logged
      // diff is always the one of the attempt that committed.
      const auditBefore = auditSnapshot(product);

      const wasOutOfStock = product.stock <= 0;
      // Snapshot of each variant's stock before this edit overwrites it,
      // so a specific size's own 0->positive transition can be detected
      // below (a product-level restock notification was firing/missing
      // based only on the SUMMED stock across sizes — see this file's
      // notifyStockAlertSubscribers for the full explanation).
      const oldVariantStockBySize = new Map(
        (product.variants || []).map((v) => [v.size, v.stock]),
      );

      product.name = req.body.name;
      product.slug = generateSlug(req.body.name);
      product.description = sanitizeProductDescription(req.body.description);
      product.nameHi = req.body.nameHi || "";
      product.descriptionHi = sanitizeProductDescription(req.body.descriptionHi);
      // Whether this specific request included a `variants` field at all
      // — not just whether it happened to be non-empty. Omitting it
      // (a partial-update script, anything that isn't the exact admin
      // edit form re-sending the full array) must fall back to the
      // product's EXISTING variants, not silently wipe them to [] and
      // start trusting req.body.price/stock instead — the same class of
      // footgun mainImageIndex/adminRemarks already guard against
      // elsewhere in this function via an explicit `!== undefined` check.
      const variantsProvided = req.body.variants !== undefined;
      const variantError = variantsProvided ? variantPriceError(req.body.variants) : null;
      if (variantError) return { priceError: variantError };
      const variants = variantsProvided
        ? parseVariants(req.body.variants)
        : product.variants;
      const hasVariants = variants.length > 0;
      if (!hasVariants && !isPositivePrice(req.body.price)) {
        return { priceError: PRICE_REQUIRED_MESSAGE };
      }

      // Same rule as addProduct — once variants exist they're the source of
      // truth for price/oldPrice/stock, not whatever was separately sent.
      product.price = hasVariants ? variants[0].price : req.body.price;
      product.oldPrice = hasVariants ? variants[0].oldPrice : req.body.oldPrice;
      // Only the admin form sends this; a script/partial update that
      // omits it keeps the existing value instead of un-verifying.
      if (req.body.mrpVerified !== undefined) {
        product.mrpVerified = req.body.mrpVerified === "true";
      }
      product.category = req.body.category;
      product.subcategories = parseSubcategories(req.body.subcategories);
      product.additionalCategories = parseSubcategories(
        req.body.additionalCategories,
      );
      // Stock the form sent with a stockBaseline (what it showed when it
      // was loaded) is a change of (stock - stockBaseline), applied to the
      // stock as it is NOW -- writing the form's own number back would undo
      // every sale, cancellation and return since the form was opened
      // ($inc writers don't bump __v, so the version check above can't
      // see them). An untouched stock field is a change of 0. Rows without
      // a baseline (a newly added size, an older client, a script) are set
      // as sent, as before.
      for (const v of variantsProvided ? variants : []) {
        if (v.stockBaseline !== undefined && oldVariantStockBySize.has(v.size)) {
          const current = oldVariantStockBySize.get(v.size);
          v.stock = current + (v.stock - v.stockBaseline);
          if (v.stock < 0) return { stockConflict: { size: v.size, available: current } };
        }
        delete v.stockBaseline;
      }
      let stock = req.body.stock;
      const stockBaseline = parseStockBaseline(req.body.stockBaseline);
      if (!hasVariants && stockBaseline !== null && Number.isFinite(Number(stock))) {
        stock = product.stock + (Number(stock) - stockBaseline);
        if (stock < 0) return { stockConflict: { available: product.stock } };
      }
      product.stock = hasVariants
        ? variants.reduce((sum, v) => sum + v.stock, 0)
        : stock;
      if (variantsProvided) {
        product.variants = variants;
      }

      product.featured = req.body.featured === "true";
      product.isActive = req.body.isActive === "true";
      product.isTrending = req.body.isTrending === "true";
      product.trendingRank = req.body.trendingRank || 0;
      product.showInNewArrivals =
        req.body.showInNewArrivals === undefined
          ? true
          : req.body.showInNewArrivals === "true";
      product.isGiftingItem = req.body.isGiftingItem === "true";
      product.willRestock =
        req.body.willRestock === undefined
          ? true
          : req.body.willRestock === "true";
      product.visibility = ["both", "online", "offline"].includes(
        req.body.visibility,
      )
        ? req.body.visibility
        : "both";

      product.fabric = req.body.fabric || "";
      product.fabricHi = req.body.fabricHi || "";
      product.color = req.body.color || "";
      product.pattern = req.body.pattern || "";
      product.size = req.body.size || "";
      product.gsm = req.body.gsm || "";
      product.gsmHi = req.body.gsmHi || "";
      product.washCare = req.body.washCare || "";
      product.washCareHi = req.body.washCareHi || "";
      product.brand = req.body.brand || "";
      product.brandHi = req.body.brandHi || "";
      product.countryOfOrigin = req.body.countryOfOrigin || "";
      product.countryOfOriginHi = req.body.countryOfOriginHi || "";
      product.whatsIncluded = req.body.whatsIncluded || "";
      product.colorVariesNote = req.body.colorVariesNote || "";
      product.colorVariesNoteHi = req.body.colorVariesNoteHi || "";
      product.localDeliveryOnly = req.body.localDeliveryOnly === "true";

      // Only bump the timestamp when the note itself actually changed —
      // otherwise re-saving the product for an unrelated edit (price,
      // stock, ...) would silently make a stale remark look freshly
      // reviewed. undefined here means the caller didn't send the field
      // at all (e.g. an older admin script) — leave the note untouched
      // rather than wiping it, same convention as the other optional
      // fields above already default to "" rather than staying undefined.
      if (req.body.adminRemarks !== undefined) {
        const nextRemarks = req.body.adminRemarks || "";
        if (nextRemarks !== product.adminRemarks) {
          product.adminRemarksUpdatedAt = new Date();
        }
        product.adminRemarks = nextRemarks;
      }

      product.isReturnable =
        req.body.isReturnable === undefined
          ? true
          : req.body.isReturnable === "true";
      product.returnPeriodDays = req.body.returnPeriodDays || 0;

      product.restockAlertEnabled = req.body.restockAlertEnabled === "true";
      product.restockAlertQuantity = req.body.restockAlertQuantity || 0;

      product.purchasePrice = hasVariants
        ? variants[0].purchasePrice
        : req.body.purchasePrice || 0;
      product.miscExpenses = req.body.miscExpenses || 0;
      if (req.body.purchaseDate) product.purchaseDate = req.body.purchaseDate;

      const oldImages = product.images.length
        ? product.images
        : [product.image].filter(Boolean);
      const oldVideos = product.videos || [];

      let existingImages = oldImages;

      if (req.body.existingImages !== undefined) {
        try {
          existingImages = JSON.parse(req.body.existingImages);
        } catch {
          existingImages = [];
        }
      }

      const finalImages = [...existingImages, ...newImages];

      if (finalImages.length === 0) return { noImages: true };

      // Preserve the current cover image when mainImageIndex isn't sent at
      // all, the same way existingImages/existingVideos already do above —
      // otherwise any script or caller that omits this field (there's no
      // reason to resend it when neither the image list nor the chosen
      // cover is changing) silently resets the cover back to the first
      // image, undoing whatever the admin had deliberately picked.
      let mainIndex = Math.max(existingImages.indexOf(product.image), 0);

      if (req.body.mainImageIndex !== undefined) {
        mainIndex = Math.min(
          Math.max(parseInt(req.body.mainImageIndex, 10) || 0, 0),
          finalImages.length - 1,
        );
      }

      product.images = finalImages;
      product.image = finalImages[mainIndex];

      let existingVideos = oldVideos;

      if (req.body.existingVideos !== undefined) {
        try {
          existingVideos = JSON.parse(req.body.existingVideos);
        } catch {
          existingVideos = [];
        }
      }

      product.videos = [...existingVideos, ...newVideos];

      await product.save();
      return { product, auditBefore, wasOutOfStock, oldVariantStockBySize, hasVariants, oldImages, oldVideos, finalImages };
    });

    if (edit.notFound) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }
    if (edit.versionConflict) {
      await deleteCloudinaryAssetsByUrl([...newImages, ...newVideos]);
      return sendVersionConflictResponse(res);
    }
    if (edit.stockConflict) {
      await deleteCloudinaryAssetsByUrl([...newImages, ...newVideos]);
      const { size, available } = edit.stockConflict;
      return res.status(409).json({
        success: false,
        message: `Stock changed while you were editing: ${size ? `size ${size} has` : "this product has"} only ${available} left now, so that reduction would go below zero. Please reload and try again.`,
      });
    }
    if (edit.priceError) {
      await deleteCloudinaryAssetsByUrl([...newImages, ...newVideos]);
      return res.status(400).json({ success: false, message: edit.priceError });
    }
    if (edit.noImages) {
      return res.status(400).json({
        success: false,
        message: "At least one product image is required",
      });
    }

    const { product, wasOutOfStock, oldVariantStockBySize, hasVariants, oldImages, oldVideos, finalImages } = edit;
    recordAuditChanges(res, edit.auditBefore, product, AUDIT_SPECS.product);
    // From here on, newImages/newVideos are legitimately part of the
    // saved product -- if anything below throws, the catch block below
    // must NOT delete them (they're no longer orphaned uploads, they're
    // live content on a product that successfully saved).
    newImages = [];
    newVideos = [];

    const removedAssets = [
      ...oldImages.filter((url) => !finalImages.includes(url)),
      ...oldVideos.filter((url) => !product.videos.includes(url)),
    ];
    if (removedAssets.length) {
      await deleteCloudinaryAssetsByUrl(removedAssets);
    }

    if (hasVariants) {
      for (const v of product.variants) {
        const oldStock = oldVariantStockBySize.get(v.size);
        const wasVariantOutOfStock = oldStock === undefined || oldStock <= 0;
        if (wasVariantOutOfStock && v.stock > 0) {
          notifyStockAlertSubscribers(product, v.size).catch((error) =>
            console.error("Notify Stock Alert Subscribers Error:", error),
          );
        }
      }
    } else if (wasOutOfStock && product.stock > 0) {
      notifyStockAlertSubscribers(product).catch((error) =>
        console.error("Notify Stock Alert Subscribers Error:", error),
      );
    }

    res.json({
      success: true,
      message: "Product updated successfully",
      product,
    });
  } catch (error) {
    // Safe unconditionally: newImages/newVideos are reset to [] the
    // moment product.save() succeeds (see above), so by the time ANY
    // error reaches here -- including Mongoose's own VersionError below
    // from two saves racing at the exact same instant -- either the
    // save never happened (these are still-orphaned new uploads, must
    // delete) or it already succeeded and there's nothing left to
    // delete (empty arrays, harmless no-op).
    await deleteCloudinaryAssetsByUrl([...newImages, ...newVideos]);

    if (isVersionConflict(error)) {
      return sendVersionConflictResponse(res);
    }

    if (error instanceof TransactionsUnavailableError) {
      return res.status(503).json({
        success: false,
        message: "Product changes can't be saved right now. Please try again in a moment.",
      });
    }

    console.error(error);

    res.status(500).json({
      success: false,
      message: "Unable to update product",
    });
  }
};

// ============================
// RESTORE PRODUCT
// ============================
export const restoreProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    product.isActive = true;
    await product.save();

    res.json({
      success: true,
      message: "Product restored successfully",
      product,
    });
  } catch (error) {
    if (isVersionConflict(error)) {
      return sendVersionConflictResponse(res);
    }

    console.error(error);

    res.status(500).json({
      success: false,
      message: "Unable to restore product",
    });
  }
};

// ============================
// UPDATE TRENDING FLAGS ONLY (Admin) — sets isTrending/trendingRank with a
// single $set and touches nothing else. updateProduct is a full-form
// replace that rebuilds variants (new size-row _ids on every save) and
// re-derives price/stock/images from the request; this needs none of that.
// updatedAt still moves (schema timestamps), like any other admin edit.
// ============================
export const updateProductTrending = async (req, res) => {
  try {
    const { isTrending, trendingRank } = req.body || {};
    const rank = Number(trendingRank);

    if (typeof isTrending !== "boolean" || !Number.isInteger(rank) || rank < 0) {
      return res.status(400).json({
        success: false,
        message: "isTrending must be true/false and trendingRank a whole number of 0 or more",
      });
    }

    // Audit "before" (PR-9b1): the two flags as they were just before.
    const before = await Product.findById(req.params.id).select("isTrending trendingRank").lean();

    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { $set: { isTrending, trendingRank: rank } },
      { returnDocument: "after", runValidators: true },
    ).select("name isTrending trendingRank updatedAt");

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    recordAuditChanges(res, before || {}, product, AUDIT_SPECS.productTrending);
    res.json({ success: true, product });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Unable to update trending",
    });
  }
};

// ============================
// DELETE PRODUCT
// ============================
export const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    product.isActive = false;
    await product.save();

    res.json({
      success: true,
      message: "Product deleted successfully",
    });
  } catch (error) {
    if (isVersionConflict(error)) {
      return sendVersionConflictResponse(res);
    }

    console.error(error);

    res.status(500).json({
      success: false,
      message: "Unable to delete product",
    });
  }
};

// ============================
// PERMANENTLY DELETE PRODUCT (Admin)
// ============================
export const permanentlyDeleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    if (product.isActive) {
      return res.status(400).json({
        success: false,
        message: "Delete this product first before removing it permanently",
      });
    }

    const [hasOrders, hasOfflineSales] = await Promise.all([
      Order.exists({ "orderItems.product": product._id }),
      OfflineSale.exists({ "items.product": product._id }),
    ]);

    if (hasOrders || hasOfflineSales) {
      return res.status(400).json({
        success: false,
        message:
          "This product has existing orders and cannot be permanently deleted",
      });
    }

    // Fetched before the bulk delete below so their photo/video Cloudinary
    // uploads can be cleaned up -- reviewController.js's own single-review
    // delete already does this (deleteCloudinaryAssetsByUrl before removing
    // the doc), but this bulk Review.deleteMany skipped it entirely, leaking
    // review media forever. Reviews don't require a completed order, so a
    // never-ordered, now-discontinued product can still have review photos
    // attached (deep bug sweep, 2026-10-20).
    const reviews = await Review.find({ product: product._id }).select(
      "images video",
    );

    await product.deleteOne();

    await deleteCloudinaryAssetsByUrl([
      product.image,
      ...product.images,
      ...product.videos,
      ...reviews.flatMap((review) => [...review.images, review.video]),
    ]);

    // Clean up dangling references — none of these block the delete
    // (unlike Order above, they're not meaningful without the product
    // they point at), so just remove them rather than guard against them.
    await Promise.all([
      Wishlist.deleteMany({ product: product._id }),
      StockAlert.deleteMany({ product: product._id }),
      Review.deleteMany({ product: product._id }),
      Question.deleteMany({ product: product._id }),
    ]);

    res.json({
      success: true,
      message: "Product permanently deleted",
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Unable to permanently delete product",
    });
  }
};

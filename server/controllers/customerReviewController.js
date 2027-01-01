import CustomerReview from "../models/CustomerReview.js";
import Product from "../models/Product.js";
import { cleanText } from "../utils/businessEnquiryConfig.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { takeSubmissionSlot } from "../utils/customerReviewRate.js";
import { CONSENT_VERSION } from "../utils/customerReviewConsent.js";
import { cleanUpCustomerReviews } from "../utils/customerReviewCleanup.js";
import { shortReviewerName } from "../utils/publicReview.js";
import { isDryRunRequest } from "../utils/isDryRunRequest.js";
import {
  LIMITS,
  REASON_CODES,
  REVIEW_TYPES,
  STATUSES,
  STATUSES_NEEDING_REASON,
  TRANSITIONS,
  containsMobile,
  generateReviewNo,
  hasReadableText,
  hideText,
  parseRequestDay,
  submissionsOpen,
  validateHideList,
  validateSubmission,
} from "../utils/customerReviewConfig.js";

// Error type and code only: a full database error can quote what the
// customer typed.
const logError = (label, error) =>
  console.error(`Customer review ${label} failed`, String(error?.name || "Error").slice(0, 60), error?.code ?? "");

const fail = (res, status, message) => res.status(status).json({ success: false, message });

// Never accept a review until the unique indexes exist, otherwise a double
// click could be stored twice.
let indexReady = null;
const ensureIndexes = () => {
  if (!indexReady) {
    indexReady = CustomerReview.init().catch((error) => {
      indexReady = null;
      throw error;
    });
  }
  return indexReady;
};

const reviewNoFor = async (requestId) =>
  (await CustomerReview.findOne({ requestId }).select("reviewNo").lean())?.reviewNo;

// ============================
// IS THE FORM OPEN? (Public)
// ============================
export const getFormStatus = (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ success: true, open: submissionsOpen() });
};

// ============================
// SUBMIT (Public, no login) — closed unless switched on
// ============================
export const submitCustomerReview = async (req, res) => {
  try {
    if (!submissionsOpen()) return fail(res, 503, "Reviews are not open yet. Please contact us on WhatsApp.");

    // Honeypot: people never see this field. Answer like a success, store nothing.
    if (req.body?.website) return res.status(201).json({ success: true, reviewNo: generateReviewNo() });

    const { error: invalid, value } = validateSubmission(req.body);
    if (invalid) return fail(res, 400, invalid);

    await ensureIndexes();

    // A retry or double click carries the same id: same answer, no new record.
    const earlier = await reviewNoFor(value.requestId);
    if (earlier) return res.status(200).json({ success: true, reviewNo: earlier });

    // The wording changed while the page was open: they must see the new one.
    if (req.body.consentVersion !== CONSENT_VERSION) {
      return fail(res, 409, "Our privacy wording has changed. Please reload the page and agree again.");
    }

    const slot = await takeSubmissionSlot(req.ip);
    if (!slot.allowed) {
      res.set("Retry-After", String(slot.retryAfterSeconds));
      return fail(res, 429, "Too many reviews from this network. Please try again later or contact us on WhatsApp.");
    }

    if (value.product && !(await Product.exists({ _id: value.product }))) return fail(res, 400, "Product is invalid");

    const now = new Date();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const saved = await CustomerReview.create({
          ...value,
          reviewNo: generateReviewNo(),
          detailsConsentAt: now,
          detailsConsentVersion: CONSENT_VERSION,
          consentAt: value.publishConsent ? now : null,
          consentVersion: value.publishConsent ? CONSENT_VERSION : "",
          history: [{ action: "submitted", to: "pending", at: now }],
        });
        return res.status(201).json({ success: true, reviewNo: saved.reviewNo });
      } catch (error) {
        if (error?.code !== 11000) throw error;
        const winner = await reviewNoFor(value.requestId);
        if (winner) return res.status(200).json({ success: true, reviewNo: winner });
        // Otherwise the review number collided: draw a new one.
      }
    }
    throw new Error("Could not allocate a review number");
  } catch (error) {
    logError("submit", error);
    return fail(res, 500, "Something went wrong. Please try again.");
  }
};

// ============================
// REVIEWS ON THE WEBSITE (Public)
// ============================
// Only with the customer's consent AND approval. The answer is built field by
// field, so nothing else of the record (mobile, email, order number, review
// number, history) can ever be sent.
const PUBLIC_LIMIT = 20;

export const getPublicCustomerReviews = async (req, res) => {
  try {
    const found = await CustomerReview.find({
      status: "approved",
      publishConsent: true,
      publishedAt: { $ne: null },
      removalRequestedAt: null,
    })
      .select("name location rating content publicText")
      .sort({ publishedAt: -1, _id: -1 })
      .limit(PUBLIC_LIMIT)
      .lean();
    const reviews = found
      .map((r) => ({
        name: r.name ? shortReviewerName(r.name) : "",
        location: r.location || "",
        rating: r.rating,
        text: r.publicText ?? r.content,
      }))
      // The approval already refuses these; checked again because it must never happen.
      .filter((r) => ![r.name, r.location, r.text].some(containsMobile));
    res.set("Cache-Control", "no-store");
    res.json({ success: true, reviews });
  } catch (error) {
    logError("public list", error);
    fail(res, 500, "Server Error");
  }
};

// ============================
// ADMIN: LIST
// ============================
// No mobile or email here: they are only in the single-review view.
const LIST_FIELDS = "reviewNo type rating title content productText name status publishConsent wantsReply createdAt";

const positiveInt = (raw, fallback) => {
  if (raw === undefined || raw === "") return fallback;
  return typeof raw === "string" && /^\d{1,6}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
};

export const listCustomerReviews = async (req, res) => {
  try {
    const { status = "", type = "", rating = "", search = "" } = req.query;
    if ([status, type, rating, search].some((v) => typeof v !== "string")) return fail(res, 400, "Invalid filter");
    if (status && !STATUSES.includes(status)) return fail(res, 400, "Invalid status filter");
    if (type && !REVIEW_TYPES.includes(type)) return fail(res, 400, "Invalid type filter");
    if (rating && !/^[1-5]$/.test(rating)) return fail(res, 400, "Invalid rating filter");
    const page = positiveInt(req.query.page, 1);
    const limit = positiveInt(req.query.limit, 20);
    if (page === null || limit === null) return fail(res, 400, "Invalid page");
    const pageSize = Math.min(limit, 100);

    // Deleted reviews are listed only when asked for.
    const filter = { status: status || { $ne: "deleted" } };
    if (type) filter.type = type;
    if (rating) filter.rating = Number(rating);
    const term = search.trim().slice(0, 100);
    if (term) {
      const rx = new RegExp(escapeRegex(term), "i");
      filter.$or = ["reviewNo", "name", "productText", "orderNumber", "title", "content"].map((f) => ({ [f]: rx }));
    }

    const [reviews, total] = await Promise.all([
      CustomerReview.find(filter)
        .select(LIST_FIELDS)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      CustomerReview.countDocuments(filter),
    ]);
    res.json({
      success: true,
      reviews,
      total,
      page,
      pages: Math.max(Math.ceil(total / pageSize), 1),
      submissionsOpen: submissionsOpen(),
    });
  } catch (error) {
    logError("list", error);
    fail(res, 500, "Server Error");
  }
};

// ============================
// ADMIN: ONE REVIEW
// ============================
export const getCustomerReview = async (req, res) => {
  try {
    const review = await CustomerReview.findById(req.params.id).populate("product", "name slug").lean();
    if (!review) return fail(res, 404, "Review not found");
    res.json({ success: true, review, nextStatuses: review.removalRequestedAt ? [] : TRANSITIONS[review.status] });
  } catch (error) {
    logError("detail", error);
    fail(res, 500, "Server Error");
  }
};

const historyEntry = (req, entry) => ({ ...entry, by: req.user._id, byName: req.user.name || "", at: new Date() });

// ============================
// ADMIN: CHANGE STATUS (approve / reject / delete / back to pending)
// Reason "customer_request" is a removal the customer asked for: it needs the
// day they asked, works on rejected and deleted reviews too, and is final.
export const updateCustomerReviewStatus = async (req, res) => {
  try {
    const { status, expectedStatus, reasonCode = "", reason = "", requestedOn } = req.body || {};
    if (!STATUSES.includes(status) || !STATUSES.includes(expectedStatus)) return fail(res, 400, "Invalid status");
    const byCustomer = reasonCode === "customer_request";
    if (byCustomer && status !== "deleted") return fail(res, 400, "A removal the customer asked for must be a delete");
    if (!byCustomer && !TRANSITIONS[expectedStatus].includes(status)) {
      return fail(res, 400, `A ${expectedStatus} review cannot be changed to ${status}`);
    }

    const reasonText = cleanText(reason);
    if (reasonText === null || reasonText.length > LIMITS.reason) return fail(res, 400, "Reason is invalid or too long");
    if (reasonCode !== "" && !REASON_CODES.includes(reasonCode)) return fail(res, 400, "Invalid reason");
    if (STATUSES_NEEDING_REASON.includes(status)) {
      if (!reasonCode) return fail(res, 400, "Please choose a reason");
      if (reasonCode === "other" && !reasonText) return fail(res, 400, "Please explain the reason");
    }

    const current = await CustomerReview.findById(req.params.id)
      .select("publishConsent createdAt removalRequestedAt title content publicTitle publicText name location")
      .lean();
    if (!current) return fail(res, 404, "Review not found");
    if (status === "approved" && !current.publishConsent) {
      return fail(res, 409, "The customer did not agree to publish this. It can only be kept as private feedback.");
    }

    // A mobile number is never published, also not one typed into the text.
    const approving = status === "approved";
    const shown = [current.publicTitle ?? current.title, current.publicText ?? current.content, current.name, current.location];
    if (approving && shown.some(containsMobile)) {
      return fail(res, 409, "This review contains a mobile number. Hide it in the text first; if it is in the name, the review cannot be approved.");
    }

    if (current.removalRequestedAt) {
      return fail(res, 409, "The customer asked for this review to be removed, so it cannot be changed any more.");
    }
    const removalRequestedAt = byCustomer ? parseRequestDay(requestedOn, current.createdAt) : null;
    if (byCustomer && !removalRequestedAt) {
      return fail(res, 400, "Please enter the day the customer asked: not in the future and not before the review was sent");
    }

    const $set = { status, isSeenByAdmin: true, publishedAt: approving ? new Date() : null };
    if (removalRequestedAt) $set.removalRequestedAt = removalRequestedAt;
    // Rejected to deleted keeps the first date, so the 90 days don't restart.
    if (!STATUSES_NEEDING_REASON.includes(status)) $set.closedAt = null;
    else if (!STATUSES_NEEDING_REASON.includes(expectedStatus)) $set.closedAt = new Date();

    // One atomic update: the status and its history entry change together,
    // and only if nobody else changed the status meanwhile.
    const updated = await CustomerReview.findOneAndUpdate(
      {
        _id: req.params.id,
        status: expectedStatus,
        removalRequestedAt: null,
        // The public text must still be the one that was checked above.
        ...(approving && { publishConsent: true, publicTitle: current.publicTitle, publicText: current.publicText }),
      },
      {
        $set,
        $push: {
          history: historyEntry(req, {
            action: "status",
            from: expectedStatus,
            to: status,
            reasonCode,
            reason: reasonText,
          }),
        },
      },
      { returnDocument: "after", runValidators: true },
    )
      .select("status")
      .lean();
    if (!updated) return fail(res, 409, "This review was just changed. Please refresh and try again.");
    res.json({ success: true, status: updated.status });
  } catch (error) {
    logError("status change", error);
    fail(res, 500, "Server Error");
  }
};

// ============================
// ADMIN: HIDE PERSONAL DETAILS in the public version
// ============================
// The body lists exact pieces of the original to cover up; an empty list
// shows the original again. The original itself never changes.
export const redactCustomerReview = async (req, res) => {
  try {
    const { error: invalid, value: pieces } = validateHideList(req.body?.hide);
    if (invalid) return fail(res, 400, invalid);

    const review = await CustomerReview.findById(req.params.id).select("title content").lean();
    if (!review) return fail(res, 404, "Review not found");
    if (pieces.some((p) => !review.title.includes(p) && !review.content.includes(p))) {
      return fail(res, 400, "Text to hide must match the review exactly");
    }

    const publicTitle = pieces.length ? hideText(review.title, pieces) : null;
    const publicText = pieces.length ? hideText(review.content, pieces) : null;
    if (pieces.length && !hasReadableText(publicText)) {
      return fail(res, 400, "Nothing would be left to read. Reject the review instead.");
    }

    // An approved review must never get a mobile number back into its public text.
    const showsMobile = [publicTitle ?? review.title, publicText ?? review.content].some(containsMobile);
    const updated = await CustomerReview.findOneAndUpdate(
      { _id: req.params.id, status: { $nin: showsMobile ? ["deleted", "approved"] : ["deleted"] } },
      {
        $set: { publicTitle, publicText },
        // How many pieces, never the hidden text itself.
        $push: {
          history: historyEntry(req, {
            action: "redacted",
            reason: pieces.length ? `${pieces.length} piece(s) of text hidden` : "Original text restored",
          }),
        },
      },
      { returnDocument: "after", runValidators: true },
    )
      .select("publicTitle publicText")
      .lean();
    if (!updated) {
      return fail(
        res,
        409,
        showsMobile
          ? "This would show a mobile number. Hide the number too, or move the review back to pending first."
          : "A deleted review cannot be edited. Restore it first.",
      );
    }
    res.json({ success: true, publicTitle: updated.publicTitle, publicText: updated.publicText });
  } catch (error) {
    logError("redact", error);
    fail(res, 500, "Server Error");
  }
};

// ============================
// ADMIN: BELL — these never touch any other kind of alert
// ============================
export const markCustomerReviewSeen = async (req, res) => {
  try {
    const { matchedCount } = await CustomerReview.updateOne({ _id: req.params.id }, { $set: { isSeenByAdmin: true } });
    if (!matchedCount) return fail(res, 404, "Review not found");
    res.json({ success: true });
  } catch (error) {
    logError("mark seen", error);
    fail(res, 500, "Server Error");
  }
};

export const markAllCustomerReviewsSeen = async (req, res) => {
  try {
    await CustomerReview.updateMany({ isSeenByAdmin: false }, { $set: { isSeenByAdmin: true } });
    res.json({ success: true });
  } catch (error) {
    logError("mark all seen", error);
    fail(res, 500, "Server Error");
  }
};

// ============================
// SCHEDULED CLEANUP (cron secret, not a login)
// ============================
// Runs whether or not submissions are open: closing the form must not stop
// old data from being deleted. ?dryRun=1 only counts. Numbers only, in the
// answer and in the log.
export const runCustomerReviewCleanup = async (req, res) => {
  try {
    const report = await cleanUpCustomerReviews({ dryRun: isDryRunRequest(req) });
    console.log("Customer review cleanup", JSON.stringify(report));
    res.json({ success: true, ...report });
  } catch (error) {
    logError("cleanup", error);
    fail(res, 500, "Server Error");
  }
};

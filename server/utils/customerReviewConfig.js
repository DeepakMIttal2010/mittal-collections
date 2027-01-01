import crypto from "crypto";
import mongoose from "mongoose";
import { ipKeyGenerator } from "express-rate-limit";
import {
  cleanLine,
  cleanText,
  isValidEmail,
  isValidRequestId,
  normaliseMobile,
} from "./businessEnquiryConfig.js";
import { CONSENT_VERSION, NOTICE_COMPLETE } from "./customerReviewConsent.js";
import { istDateString, istDayStart, istTodayString } from "./istDate.js";

// Customer Reviews, Phase 1: feedback anyone can leave without an account.
// Separate from the product Review module (login + delivered order + loyalty
// bonus): nothing here touches product ratings or points.

export const REVIEW_TYPES = ["product", "website", "service", "overall"];

export const TOPICS = {
  product: ["bedsheets", "comforters", "blankets-quilts", "curtains", "towels", "mattress-covers", "other"],
  website: ["design", "navigation", "product-info", "photos", "pricing", "speed", "mobile", "overall"],
  service: ["support", "whatsapp", "enquiry", "ordering", "delivery", "after-sales", "other"],
  overall: ["satisfaction", "trust", "quality", "value", "recommend"],
};

export const STATUSES = ["pending", "approved", "rejected", "deleted"];

// Which status may follow which. A rejected or deleted review goes back to
// "pending" first, so it is always looked at again before it can be approved.
export const TRANSITIONS = {
  pending: ["approved", "rejected", "deleted"],
  approved: ["pending", "rejected", "deleted"],
  rejected: ["pending", "deleted"],
  deleted: ["pending"],
};

// Why a review was rejected or deleted. "It is negative" is deliberately not
// a choice. "other" needs an explanation in words.
export const REASON_CODES = [
  "spam",
  "abusive",
  "personal_info",
  "irrelevant",
  "illegal",
  "duplicate",
  "customer_request",
  "other",
];
export const STATUSES_NEEDING_REASON = ["rejected", "deleted"];

export const LIMITS = Object.freeze({
  name: 100,
  location: 60,
  email: 254,
  productText: 150,
  orderNumber: 60,
  title: 120,
  content: 2000,
  reason: 500,
  hideItems: 20,
  hideMinLength: 2,
  hideMaxLength: 200,
});

// How long data is kept, in days. Counted from: the day it was sent
// (general), the day it was rejected or deleted (closed), the day the
// customer asked for removal (customerRequest). The privacy notice promises
// these periods, so change both together. safetyDays: how much earlier the
// daily cleanup acts, to keep the promise even if a run is missed.
export const RETENTION = Object.freeze({ generalDays: 365, closedDays: 90, customerRequestDays: 30, safetyDays: 2 });

// Only a final version such as "2027-01-v1" counts as approved wording;
// "draft" or anything else unexpected does not.
const FINAL_CONSENT_VERSION = /^\d{4}-\d{2}-v\d+$/;

// Submissions stay closed unless ALL of these hold:
// - the switch is exactly "true",
// - the rate-limit key exists (without it there is no safe way to count by
//   network, so we refuse instead of running unlimited),
// - the consent wording is final, so nobody ever agrees to a draft,
// - the privacy notice is complete and the owner has approved it.
export const submissionsOpen = () =>
  process.env.CUSTOMER_REVIEWS_ENABLED === "true" &&
  Boolean(process.env.CUSTOMER_REVIEWS_HASH_SECRET) &&
  FINAL_CONSENT_VERSION.test(CONSENT_VERSION) &&
  NOTICE_COMPLETE === true;

const NO_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const generateReviewNo = () => {
  let tail = "";
  for (let i = 0; i < 8; i += 1) tail += NO_CHARS[crypto.randomInt(NO_CHARS.length)];
  return `CR-${tail}`;
};

// Keyed hash of the network address (IPv6 by its /56 block, since one home
// owns a whole block). The raw address is never stored.
export const hashNetwork = (ip) =>
  crypto
    .createHmac("sha256", `customer-review-ip:${process.env.CUSTOMER_REVIEWS_HASH_SECRET}`)
    .update(ipKeyGenerator(String(ip || "unknown").replace(/^::ffff:/, "")))
    .digest("hex")
    .slice(0, 40);

const bad = (message) => ({ error: message });
const isBlank = (v) => v === undefined || v === null || v === "";

const optionalLine = (raw, label, max) => {
  if (isBlank(raw)) return { value: "" };
  const v = cleanLine(raw);
  if (v === null) return bad(`${label} is invalid`);
  if (v.length > max) return bad(`${label} is too long`);
  return { value: v };
};

const optionalFlag = (raw, label) => {
  if (raw === undefined || raw === null) return { value: false };
  return typeof raw === "boolean" ? { value: raw } : bad(`${label} is invalid`);
};

/** Validates a public submission. Returns { error } or { value } with only known fields. */
export const validateSubmission = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Invalid request");
  if (!isValidRequestId(body.requestId)) return bad("Invalid request");
  if (body.detailsConsent !== true) return bad("Please agree that we may store and use your feedback");

  const { type, rating } = body;
  if (typeof type !== "string" || !REVIEW_TYPES.includes(type)) return bad("Please choose what you are reviewing");
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return bad("Please give a rating from 1 to 5 stars");

  const rawTopics = body.topics ?? [];
  if (
    !Array.isArray(rawTopics) ||
    rawTopics.length > TOPICS[type].length ||
    rawTopics.some((t) => typeof t !== "string" || !TOPICS[type].includes(t))
  ) {
    return bad("Selected topics are invalid");
  }

  const content = cleanText(body.content);
  if (!content) return bad("Please write your review");
  if (content.length > LIMITS.content) return bad("Review is too long");

  // Contact details are only kept to send a reply. Without that request they
  // are dropped here, whatever the form sent.
  const wantsReply = optionalFlag(body.wantsReply, "Reply choice");
  if (wantsReply.error) return wantsReply;
  const contact = wantsReply.value ? body : {};

  const lines = {};
  for (const [source, key, label] of [
    [body, "name", "Name"],
    [body, "title", "Title"],
    [contact, "orderNumber", "Order number"],
    [body, "productText", "Product name"],
  ]) {
    const r = optionalLine(source[key], label, LIMITS[key]);
    if (r.error) return r;
    lines[key] = r.value;
  }

  // A city only. No digits: that keeps out phone numbers, PIN codes and most addresses.
  const location = optionalLine(body.location, "City", LIMITS.location);
  if (location.error) return location;
  if (/\p{Nd}/u.test(location.value)) return bad("Please write only your city, without numbers");

  let mobile = "";
  if (!isBlank(contact.mobile)) {
    mobile = normaliseMobile(contact.mobile);
    if (!mobile) return bad("Please enter a valid 10-digit mobile number");
  }

  let email = "";
  if (!isBlank(contact.email)) {
    const e = cleanLine(contact.email);
    if (e === null || !isValidEmail(e)) return bad("Please enter a valid email address");
    email = e.toLowerCase();
  }

  let product = null;
  if (type === "product" && !isBlank(body.product)) {
    if (typeof body.product !== "string" || !/^[0-9a-f]{24}$/i.test(body.product)) return bad("Product is invalid");
    product = new mongoose.Types.ObjectId(body.product);
  }

  const publishConsent = optionalFlag(body.publishConsent, "Consent");
  if (publishConsent.error) return publishConsent;
  if (wantsReply.value && !mobile && !email) return bad("Please add a mobile number or email so we can reply");

  return {
    value: {
      requestId: body.requestId.toLowerCase(),
      type,
      topics: [...new Set(rawTopics)],
      product,
      productText: type === "product" ? lines.productText : "",
      rating,
      title: lines.title,
      content,
      language: body.language === "hi" ? "hi" : "en",
      name: lines.name,
      location: location.value,
      mobile,
      email,
      orderNumber: lines.orderNumber,
      wantsReply: wantsReply.value,
      publishConsent: publishConsent.value,
    },
  };
};

/**
 * The day (IST) a customer asked for removal, as "YYYY-MM-DD". It may be
 * earlier than today, but not before the review was sent.
 */
export const parseRequestDay = (raw, sentAt) => {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const day = istDayStart(raw);
  // The second check refuses days such as 31 February.
  if (Number.isNaN(day.getTime()) || istDateString(day) !== raw) return null;
  if (raw > istTodayString() || raw < istDateString(sentAt)) return null;
  return day;
};

// An Indian mobile number anywhere in the text, also with spaces, dots, dashes
// or brackets in between, +91 or 0 in front, or in Hindi digits.
export const containsMobile = (text) =>
  /[6-9](?:[\s.()-]*\d){9}/.test(String(text || "").replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x966)));

export const HIDDEN_MARK = "•••";

/** Validates the admin's list of exact pieces of text to hide. */
export const validateHideList = (raw) => {
  if (!Array.isArray(raw) || raw.length > LIMITS.hideItems) return bad("Invalid list of text to hide");
  for (const item of raw) {
    if (typeof item !== "string" || !item.trim()) return bad("Text to hide cannot be empty");
    if (item.length < LIMITS.hideMinLength) return bad("Text to hide is too short");
    if (item.length > LIMITS.hideMaxLength) return bad("Text to hide is too long");
  }
  return { value: [...new Set(raw)] };
};

// Replaces every occurrence of the given pieces with a visible mark. Works on
// positions in the ORIGINAL text, so an admin can only cover words up, never
// add or reword anything, and the reader can see that something was covered.
export const hideText = (original, pieces) => {
  const covered = new Array(original.length).fill(false);
  for (const piece of pieces) {
    for (let at = original.indexOf(piece); at !== -1; at = original.indexOf(piece, at + 1)) {
      covered.fill(true, at, at + piece.length);
    }
  }
  let out = "";
  for (let i = 0; i < original.length; i += 1) {
    if (!covered[i]) out += original[i];
    else if (i === 0 || !covered[i - 1]) out += HIDDEN_MARK;
  }
  return out;
};

export const hasReadableText = (text) => /[\p{L}\p{N}]/u.test(text);

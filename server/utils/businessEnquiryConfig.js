import crypto from "crypto";
import { istTodayString } from "./istDate.js";

// MCBP Phase 1 (enquiry collection only). Keep BUSINESS_CATEGORIES in step
// with client/src/config/businessConfig.js — no shared code between client
// and server in this repo, so the list is intentionally duplicated.
export const BUSINESS_CATEGORIES = [
  "Clothing & Fashion",
  "Home Furnishing & Decor",
  "Electronics",
  "Food & Beverages",
  "Beauty & Personal Care",
  "Handicrafts & Gifts",
  "Footwear",
  "Furniture",
  "Grocery",
  "Industrial Products",
  "Other",
];

export const ENQUIRY_TYPES = ["WEBSITE", "SELLER"];

export const STATUSES = [
  "New",
  "Contacted",
  "Requirement Discussed",
  "Quotation Sent",
  "Converted",
  "Not Interested",
  "Closed",
];

export const SELLER_BUSINESS_TYPES = ["Manufacturer", "Wholesaler", "Retailer", "Other"];
export const YES_NO = ["yes", "no"];

// Bump when the privacy notice text changes; stored with every consent.
export const PRIVACY_NOTICE_VERSION = "2026-12-v1";

export const MIN_FILL_MS = 3000;
export const MAX_FILL_MS = 24 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isValidRequestId = (v) => typeof v === "string" && UUID_RE.test(v);

// Plain string ops, no backtracking-prone regex (same approach as
// contactController's isValidEmail).
export const isValidEmail = (email) => {
  if (typeof email !== "string" || email.length > 254) return false;
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (/\s/.test(local) || /\s/.test(domain)) return false;
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) return false;
  return true;
};

// Indian mobile: 10 digits starting 6-9. Accepts +91 / 91 / 0 prefixes and
// spaces or dashes; always returns the bare 10 digits (or "" if invalid).
export const normaliseMobile = (raw) => {
  if (typeof raw !== "string") return "";
  let d = raw.replace(/[\s-]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
};

// Strips control characters (incl. CR/LF) from single-line fields.
export const cleanLine = (v) =>
  // eslint-disable-next-line no-control-regex
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : null;

// Multi-line text: keeps newlines/tabs, drops other control characters.
export const cleanText = (v) =>
  // eslint-disable-next-line no-control-regex
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : null;

const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const generateReferenceNo = (now = new Date()) => {
  const yy = String(now.getUTCFullYear()).slice(2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  // randomInt draws uniformly (no modulo bias on random bytes).
  let tail = "";
  for (let i = 0; i < 5; i++) tail += REF_CHARS[crypto.randomInt(REF_CHARS.length)];
  return `MCBP-${yy}${mm}-${tail}`;
};

// Keyed hash of the client IP for one IST day (raw IP is never stored).
// Deliberately NO fallback to JWT_SECRET: with no dedicated secret the hash
// is simply left empty and the enquiry is still saved.
export const hashEnquiryIp = (ip) => {
  const secret = process.env.BUSINESS_ENQUIRY_HASH_SECRET;
  if (!secret || !ip) return "";
  return crypto
    .createHmac("sha256", `business-enquiry-ip:${secret}`)
    .update(`${istTodayString()}|${String(ip).replace(/^::ffff:/, "")}`)
    .digest("hex")
    .slice(0, 40);
};

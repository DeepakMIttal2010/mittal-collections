import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import MailLog from "../models/MailLog.js";
import { MAIL_TYPES } from "./mailTypes.js";

// A1 Mail Log: turns one sendEmail() outcome into one record per recipient
// (models/MailLog.js). Rules (owner-approved 2026-12-04):
// - never stores the email body; the subject is masked (sanitizeSubject);
// - never slows or breaks the email: callers do NOT await it, it never
//   throws or rejects, and a failed write is reported only as
//   MAIL_LOG_WRITE_FAILED with the error's name/code -- no address, no
//   subject, no message text (a duplicate-key message would contain an
//   address).

export { MAIL_TYPES };

const SUBJECT_MAX = 200;
const REASON_MAX = 200;

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// Masks what must not sit in a log even if a customer typed it into a
// ticket subject: email addresses, phone numbers (also spaced/hyphenated)
// and OTP-like codes (6+ digits standing on their own). Order ids (hex, so
// digits run into letters), prices and short numbers are kept.
export const sanitizeSubject = (value) => {
  let text = String(value ?? "").replace(/\s+/g, " ").trim();
  text = text.replace(/[^\s@<>()[\]"',;:]+@[^\s@<>()[\]"',;:]+\.[^\s@<>()[\]"',;:]+/g, "•••@•••");
  text = text.replace(/(?<![\w])\+?\d[\d -]{4,}\d(?![\w])/g, (match) =>
    match.replace(/\D/g, "").length >= 6 ? "••••" : match,
  );
  return cut(text, SUBJECT_MAX);
};

// A failure reason without secrets: long token-like strings (API keys,
// signatures) are hidden and the text is capped.
export const sanitizeReason = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value)
    .replace(/[A-Za-z0-9_-]{24,}/g, "[hidden]")
    .replace(/\s+/g, " ")
    .trim();
  return cut(text, REASON_MAX);
};

const idOrNull = (value) => (value && mongoose.isValidObjectId(value) ? value : null);

// Builds the per-recipient records for one send.
export const buildMailLogRecords = ({ sendId, toList, bccList, adminEmails, subject, meta = {}, status, messageId, failureReason }) => {
  const admins = new Set((adminEmails || []).map((email) => email.toLowerCase()));
  const type = MAIL_TYPES.includes(meta?.type) ? meta.type : "other";
  const shared = {
    sendId,
    messageId: typeof messageId === "string" && messageId ? messageId : null,
    type,
    subject: sanitizeSubject(subject),
    user: idOrNull(meta?.userId),
    order: idOrNull(meta?.orderId),
    sentBy: idOrNull(meta?.sentBy),
    status,
    failureReason: status === "failed" ? sanitizeReason(failureReason) : null,
    source: "live",
  };
  const records = [];
  for (const [role, list] of [["to", toList], ["bcc", bccList]]) {
    for (const email of list || []) {
      const recipient = String(email).trim().toLowerCase();
      records.push({ ...shared, recipient, role, audience: admins.has(recipient) ? "admin" : "customer" });
    }
  }
  return records;
};

// Fire-and-forget: returns nothing the caller should wait for. Any error
// (bad input, database down, duplicate) is caught here and reported without
// personal data, so it can never become an unhandled rejection.
export const logMailSend = (details) => {
  Promise.resolve()
    .then(() => {
      const records = buildMailLogRecords(details);
      if (records.length === 0) return null;
      return MailLog.insertMany(records, { ordered: false });
    })
    .catch((error) => {
      console.error("MAIL_LOG_WRITE_FAILED", { error: error?.name || "Error", code: error?.code ?? null });
    });
};

// A1b: the same safety rules for an email that was deliberately NOT sent.
// One "skipped" record per customer/order/notice/reason: callers that run
// every day pass a fixed sendId built from those, and a repeat (or a second
// run at the same moment) hits the unique index -- a duplicate is expected
// and ignored without a log line. Nothing is stored but ids, the type, the
// notice, the reason code and the customer's own address (null if none), or
// for an alert to the business (audience "admin") the business address.
const isDuplicateKey = (error) =>
  error?.code === 11000 ||
  (Array.isArray(error?.writeErrors) && error.writeErrors.length > 0 && error.writeErrors.every((e) => (e?.code ?? e?.err?.code) === 11000));

export const logMailSkip = ({ sendId, type, userId, orderId, recipient, reasonCode, notice, audience = "customer" }) => {
  Promise.resolve()
    .then(() =>
      MailLog.insertMany(
        [
          {
            sendId: sendId || randomUUID(),
            messageId: null,
            recipient: recipient ? String(recipient).trim().toLowerCase() : null,
            role: "to",
            audience,
            type: MAIL_TYPES.includes(type) ? type : "other",
            subject: "",
            user: idOrNull(userId),
            order: idOrNull(orderId),
            status: "skipped",
            reasonCode,
            notice: notice || null,
            source: "live",
          },
        ],
        { ordered: false },
      ),
    )
    .catch((error) => {
      if (isDuplicateKey(error)) return;
      console.error("MAIL_LOG_WRITE_FAILED", { error: error?.name || "Error", code: error?.code ?? null });
    });
};

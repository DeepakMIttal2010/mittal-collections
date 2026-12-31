import { sendEmail, parseEmailList } from "../config/mailer.js";
import { sendLimitedAlert } from "./enquiryAlertLimit.js";
import { escapeHtml } from "./escapeHtml.js";

// Notification email for IT Services enquiries (the IT form posts to the shared
// /api/contact and marks its messages with this exact subject).
//
// Recipients come from server-side environment variables, never from code or
// the request:
//   IT_ENQUIRY_NOTIFY_TO   optional, comma-separated; defaults to the public business mailbox
//   IT_ENQUIRY_NOTIFY_BCC  optional, comma-separated; set in the hosting dashboard only
// Delivery uses the existing sendEmail() (Brevo); the Mail Log records the outcome
// (status and masked subject, never the body).

export const IT_ENQUIRY_SUBJECT = "IT Services Enquiry";
export const IT_ENQUIRY_DEFAULT_TO = "info@mittalcollections.com";

// One line, no control characters (including CR/LF), capped. Used for anything
// that ends up in the email subject.
const isControl = (code) => code < 32 || code === 127 || code === 0x2028 || code === 0x2029;
const oneLine = (value, max) =>
  Array.from(String(value ?? ""))
    .map((ch) => (isControl(ch.codePointAt(0)) ? " " : ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

// The IT form folds its structured fields into the message text:
//   Country: ... / Business: ... / Service: ... / Budget: ...  <blank line>  details
// Only the header block (before the first blank line) is read; the first line for a
// label wins, so label-like text typed into the details cannot override it.
export const parseItEnquiryMessage = (message) => {
  const lines = String(message ?? "").replace(/\r\n?/g, "\n").split("\n");
  const sep = lines.indexOf("");
  const header = sep === -1 ? lines : lines.slice(0, sep);
  const details = sep === -1 ? "" : lines.slice(sep + 1).join("\n").trim();
  const field = (label) => {
    const hit = header.find((l) => l.startsWith(`${label}:`));
    const value = hit ? hit.slice(label.length + 1).trim() : "";
    return value && value !== "-" ? value : "";
  };
  return {
    country: field("Country"),
    business: field("Business"),
    service: field("Service"),
    budget: field("Budget"),
    details: sep === -1 ? String(message ?? "").trim() : details,
  };
};

const formatIst = (date) =>
  new Date(date).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " IST";

export const buildItEnquiryEmail = (doc) => {
  const parsed = parseItEnquiryMessage(doc.message);
  const enquiryType = oneLine(parsed.service, 80) || "General enquiry";
  const subject = `New IT Services Enquiry – ${enquiryType}`;
  const when = formatIst(doc.createdAt || Date.now());
  const requestId = String(doc._id);

  const rows = [
    ["Customer name", doc.name],
    ["Customer email", doc.email],
    ["Customer phone", doc.mobile || "Not provided"],
    ["Business", parsed.business || "Not provided"],
    ["Country", parsed.country || "Not provided"],
    ["Enquiry type", enquiryType],
    ["Service requested", parsed.service || "Not specified"],
    ["Budget", parsed.budget || "Not specified"],
    ["Received", when],
    ["Request ID", requestId],
  ];

  const rowHtml = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 14px 6px 0;color:#5b6b7b;font-size:13px;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td><td style="padding:6px 0;color:#10243a;font-size:14px;vertical-align:top">${escapeHtml(value)}</td></tr>`
    )
    .join("");

  const html = `<div style="max-width:620px;margin:0 auto;padding:20px;font-family:Arial,Helvetica,sans-serif">
  <div style="background:#10243a;color:#ffffff;padding:14px 18px;border-radius:8px 8px 0 0;font-size:16px;font-weight:bold">New IT Services enquiry</div>
  <div style="border:1px solid #dbe3ea;border-top:0;border-radius:0 0 8px 8px;padding:18px">
    <table style="border-collapse:collapse;width:100%">${rowHtml}</table>
    <h3 style="margin:18px 0 6px;color:#10243a;font-size:14px">Customer message</h3>
    <div style="background:#f4f7fa;border-radius:6px;padding:12px;color:#10243a;font-size:14px;line-height:1.5">${escapeHtml(parsed.details || "(no details)").replace(/\r?\n/g, "<br>")}</div>
    <p style="margin:16px 0 0;color:#5b6b7b;font-size:12px">Sent automatically by the Mittal Collections website. The enquiry is also saved in Admin &gt; Messages.</p>
  </div>
</div>`;

  const text = [
    "New IT Services enquiry",
    "",
    ...rows.map(([label, value]) => `${label}: ${String(value ?? "").replace(/\s+/g, " ").trim()}`),
    "",
    "Customer message:",
    parsed.details || "(no details)",
    "",
    "Sent automatically by the Mittal Collections website. The enquiry is also saved in Admin > Messages.",
  ].join("\n");

  return { subject, html, text };
};

export const getItEnquiryRecipients = () => {
  const to = parseEmailList(process.env.IT_ENQUIRY_NOTIFY_TO);
  return {
    to: to.length ? to : [IT_ENQUIRY_DEFAULT_TO],
    bcc: parseEmailList(process.env.IT_ENQUIRY_NOTIFY_BCC),
  };
};

// Called only AFTER the enquiry is saved. Throws if sending fails; the caller must
// catch so a mail problem can never undo or hide a saved enquiry. Returns false when the hourly limit held it
// back (enquiryAlertLimit.js), otherwise true.
export const sendItEnquiryNotification = async (doc) => {
  const { to, bcc } = getItEnquiryRecipients();
  const { subject, html, text } = buildItEnquiryEmail(doc);
  const send = () => sendEmail({ to, bcc, subject, html, text, meta: { type: "admin_it_enquiry" } });
  return sendLimitedAlert({ enquiry: doc, type: "admin_it_enquiry", to, send });
};

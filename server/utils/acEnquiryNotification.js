import { sendEmail, parseEmailList } from "../config/mailer.js";
import { sendLimitedAlert } from "./enquiryAlertLimit.js";
import { escapeHtml } from "./escapeHtml.js";

// Notification email for Accounting Services enquiries (the form posts to the shared
// /api/contact and marks its messages with this exact subject). Same behaviour as
// itEnquiryNotification.js, kept separate so neither service depends on the other.
//
// Recipients come from server-side environment variables, never from code or the request:
//   AC_ENQUIRY_NOTIFY_TO   optional, comma-separated; defaults to the public business mailbox
//   AC_ENQUIRY_NOTIFY_BCC  optional, comma-separated; set in the hosting dashboard only

export const AC_ENQUIRY_SUBJECT = "Accounting Services Enquiry";
export const AC_ENQUIRY_DEFAULT_TO = "info@mittalcollections.com";

// One line, no control characters (including CR/LF), capped: used in the email subject.
const isControl = (code) => code < 32 || code === 127 || code === 0x2028 || code === 0x2029;
const oneLine = (value, max) =>
  Array.from(String(value ?? ""))
    .map((ch) => (isControl(ch.codePointAt(0)) ? " " : ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

// The form folds its structured fields into the message text:
//   Business: ... / Business type: ... / Service needed: ...  <blank line>  details
// Only the lines before the first blank line are read as fields, so label-like text
// typed into the details cannot override them.
export const parseAcEnquiryMessage = (message) => {
  const lines = String(message ?? "").replace(/\r\n?/g, "\n").split("\n");
  const sep = lines.indexOf("");
  const header = sep === -1 ? lines : lines.slice(0, sep);
  const field = (label) => {
    const hit = header.find((l) => l.startsWith(`${label}:`));
    const value = hit ? hit.slice(label.length + 1).trim() : "";
    return value === "-" ? "" : value;
  };
  return {
    business: field("Business"),
    businessType: field("Business type"),
    service: field("Service needed"),
    details: (sep === -1 ? lines : lines.slice(sep + 1)).join("\n").trim(),
  };
};

const formatIst = (date) =>
  new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST";

export const buildAcEnquiryEmail = (doc) => {
  const parsed = parseAcEnquiryMessage(doc.message);
  const subject = `New Accounting Services Enquiry – ${oneLine(parsed.service, 80) || "General enquiry"}`;
  const details = parsed.details || "(no details)";
  const footer = "Sent automatically by the Mittal Collections website. The enquiry is also saved in Admin > Messages.";

  const rows = [
    ["Customer name", doc.name],
    ["Customer email", doc.email],
    ["Customer phone", doc.mobile || "Not provided"],
    ["Business", parsed.business || "Not provided"],
    ["Business type", parsed.businessType || "Not provided"],
    ["Service needed", parsed.service || "Not specified"],
    ["Received", formatIst(doc.createdAt || Date.now())],
    ["Request ID", String(doc._id)],
  ];

  const rowHtml = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 14px 6px 0;color:#5b6b7b;font-size:13px;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td><td style="padding:6px 0;color:#10243a;font-size:14px;vertical-align:top">${escapeHtml(value)}</td></tr>`
    )
    .join("");

  const html = `<div style="max-width:620px;margin:0 auto;padding:20px;font-family:Arial,Helvetica,sans-serif">
  <div style="background:#10243a;color:#ffffff;padding:14px 18px;border-radius:8px 8px 0 0;font-size:16px;font-weight:bold">New Accounting Services enquiry</div>
  <div style="border:1px solid #dbe3ea;border-top:0;border-radius:0 0 8px 8px;padding:18px">
    <table style="border-collapse:collapse;width:100%">${rowHtml}</table>
    <h3 style="margin:18px 0 6px;color:#10243a;font-size:14px">Customer message</h3>
    <div style="background:#f4f7fa;border-radius:6px;padding:12px;color:#10243a;font-size:14px;line-height:1.5">${escapeHtml(details).replace(/\n/g, "<br>")}</div>
    <p style="margin:16px 0 0;color:#5b6b7b;font-size:12px">${escapeHtml(footer)}</p>
  </div>
</div>`;

  const text = [
    "New Accounting Services enquiry",
    "",
    ...rows.map(([label, value]) => `${label}: ${String(value ?? "").replace(/\s+/g, " ").trim()}`),
    "",
    "Customer message:",
    details,
    "",
    footer,
  ].join("\n");

  return { subject, html, text };
};

// Called only AFTER the enquiry is saved. Throws if sending fails; the caller must
// catch so a mail problem can never undo or hide a saved enquiry. Returns false when the hourly limit held it
// back (enquiryAlertLimit.js), otherwise true.
export const sendAcEnquiryNotification = async (doc) => {
  const list = parseEmailList(process.env.AC_ENQUIRY_NOTIFY_TO);
  const to = list.length ? list : [AC_ENQUIRY_DEFAULT_TO];
  const bcc = parseEmailList(process.env.AC_ENQUIRY_NOTIFY_BCC);
  const send = () => sendEmail({ to, bcc, ...buildAcEnquiryEmail(doc), meta: { type: "admin_ac_enquiry" } });
  return sendLimitedAlert({ enquiry: doc, type: "admin_ac_enquiry", to, send });
};

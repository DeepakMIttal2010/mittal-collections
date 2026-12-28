import { sendEmail } from "../config/mailer.js";
import ContactMessage from "../models/ContactMessage.js";
import { AC_ENQUIRY_SUBJECT } from "./acEnquiryNotification.js";

// "We received your enquiry" email to the person who filled in the Accounting Services form.
//
// Anyone can type someone else's address into a public form, so this email:
//  - is one fixed text: nothing typed in the form (name, message, links) is ever repeated in it
//  - goes to one address at most once in 24 hours, however many enquiries carry it
// English and Hindi together, because the form does not say which language was used.

const SITE = "https://www.mittalcollections.com";
// Same public business line as client/src/config/businessContact.js (a test compares the two).
export const AC_WHATSAPP_URL = "https://wa.me/919711208074";
const CONTACT_EMAIL = "info@mittalcollections.com";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const COPY = {
  en: {
    title: "Thank you. We have received your enquiry.",
    body: "Thank you for contacting Mittal Collections Accounting Services. We will read your enquiry and contact you soon.",
    safeTitle: "Please keep your documents safe",
    safe: "Please do not email bills, bank statements, PAN, GSTIN or other financial documents. We will first agree with you how to share them.",
  },
  hi: {
    title: "धन्यवाद। हमें आपकी पूछताछ मिल गई है।",
    body: "Mittal Collections Accounting Services से संपर्क करने के लिए धन्यवाद। हम आपकी पूछताछ पढ़कर जल्द आपसे संपर्क करेंगे।",
    safeTitle: "कृपया अपने दस्तावेज़ सुरक्षित रखें",
    safe: "कृपया बिल, बैंक स्टेटमेंट, PAN, GSTIN या कोई वित्तीय दस्तावेज़ ईमेल न करें। उन्हें साझा करने का तरीका पहले आपके साथ तय किया जाएगा।",
  },
};
const IGNORE = "If you did not send this enquiry, you can ignore this email. / अगर यह पूछताछ आपने नहीं भेजी, तो इस ईमेल को अनदेखा करें।";
const NOT_CA = "Bookkeeping and accounting support. Not a CA firm.";

const block = ({ title, body, safeTitle, safe }, lang) => `
        <div lang="${lang}">
          <h1 style="margin:0 0 10px;font-size:21px;line-height:1.4;color:#10243a">${title}</h1>
          <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#334155">${body}</p>
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:12px 14px;font-size:14px;line-height:1.6;color:#92400e"><strong>${safeTitle}</strong><br>${safe}</div>
        </div>`;

export const buildAcConfirmationEmail = () => {
  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fa"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #dbe3ea;font-family:'Segoe UI',Roboto,Arial,'Noto Sans Devanagari',sans-serif">
    <tr><td style="padding:20px 24px 16px">
      <div style="font-size:22px;font-weight:bold;letter-spacing:.5px;color:#1e293b">MITTAL <span style="color:#b45309">COLLECTIONS</span></div>
      <div style="font-size:12px;font-style:italic;color:#92400e">Clarity in Accounts. Confidence in Business.</div>
    </td></tr>
    <tr><td style="background:#10243a;padding:11px 24px;font-size:13px;font-weight:bold;letter-spacing:.8px;color:#5eead4">ACCOUNTING SERVICES</td></tr>
    <tr><td style="padding:28px 24px 8px">${block(COPY.en, "en")}
    </td></tr>
    <tr><td style="padding:16px 24px 8px"><div style="border-top:1px solid #dbe3ea;padding-top:24px">${block(COPY.hi, "hi")}</div></td></tr>
    <tr><td style="padding:18px 24px 28px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#0f766e;border-radius:8px"><a href="${AC_WHATSAPP_URL}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">Chat on WhatsApp</a></td></tr></table>
      <p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#334155">Email: <a href="mailto:${CONTACT_EMAIL}" style="color:#0f766e">${CONTACT_EMAIL}</a></p>
    </td></tr>
    <tr><td style="background:#10243a;padding:18px 24px;font-size:12px;line-height:1.7;color:#cbd5e1">
      ${NOT_CA}<br>
      <a href="${SITE}/accounting-services" style="color:#5eead4">Accounting Services</a> &nbsp;|&nbsp; <a href="${SITE}/policies/privacy-policy" style="color:#5eead4">Privacy Policy</a><br>
      ${IGNORE}
    </td></tr>
  </table>
</td></tr></table>`;

  const plain = ({ title, body, safeTitle, safe }) => [title, "", body, "", `${safeTitle}: ${safe}`];
  const text = [
    "MITTAL COLLECTIONS - Accounting Services",
    "",
    ...plain(COPY.en),
    "",
    ...plain(COPY.hi),
    "",
    `WhatsApp: ${AC_WHATSAPP_URL}`,
    `Email: ${CONTACT_EMAIL}`,
    `Privacy Policy: ${SITE}/policies/privacy-policy`,
    "",
    NOT_CA,
    IGNORE,
  ].join("\n");

  return { subject: "We received your enquiry – Mittal Collections Accounting Services", html, text };
};

// Called only AFTER the enquiry is saved. Returns false when skipped (this address had an enquiry in the
// last 24 hours). Throws if sending fails; the caller must catch.
export const sendAcEnquiryConfirmation = async (doc) => {
  const earlier = await ContactMessage.exists({
    _id: { $ne: doc._id },
    email: doc.email,
    subject: AC_ENQUIRY_SUBJECT,
    createdAt: { $gte: new Date(Date.now() - ONE_DAY_MS) },
  });
  if (earlier) return false;
  await sendEmail({ to: doc.email, ...buildAcConfirmationEmail(), meta: { type: "ac_enquiry_confirmation" } });
  return true;
};

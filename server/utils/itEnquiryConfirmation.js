import { sendEmail } from "../config/mailer.js";
import MailLog from "../models/MailLog.js";
import { logMailSkip } from "./mailLog.js";
import { IT_ENQUIRY_DEFAULT_TO } from "./itEnquiryNotification.js";

// "We received your enquiry" email to the person who filled in the IT Services form.
//
// Anyone can type someone else's address into a public form, so this email:
//  - is one fixed text: nothing typed in the form (name, message, links) is ever repeated in it
//  - goes to one address at most once in 24 hours, however many enquiries carry it
// English and Hindi together, because the form does not say which language was used.

const SITE = "https://www.mittalcollections.com";
const PRIVACY_URL = `${SITE}/policies/it-services-privacy-policy`;
// Same public business line as client/src/config/businessContact.js (a test compares the two).
export const IT_WHATSAPP_URL = "https://wa.me/919711208074";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const COPY = {
  en: {
    title: "Thank you. We have received your enquiry.",
    body: "Thank you for contacting Mittal Collections IT Services. We will read your enquiry and contact you soon.",
    safeTitle: "Please keep your information safe",
    safe: "Please do not email passwords, OTPs, bank or card details, or website and server logins. If any access is needed later, we will first agree with you how to share it.",
  },
  hi: {
    title: "धन्यवाद। हमें आपकी पूछताछ मिल गई है।",
    body: "Mittal Collections IT Services से संपर्क करने के लिए धन्यवाद। हम आपकी पूछताछ पढ़कर जल्द आपसे संपर्क करेंगे।",
    safeTitle: "कृपया अपनी जानकारी सुरक्षित रखें",
    safe: "कृपया पासवर्ड, OTP, बैंक या कार्ड की जानकारी, या वेबसाइट और सर्वर के लॉगिन ईमेल न करें। बाद में किसी एक्सेस की ज़रूरत हुई, तो उसे साझा करने का तरीका पहले आपके साथ तय किया जाएगा।",
  },
};
const IGNORE = "If you did not send this enquiry, you can ignore this email. / अगर यह पूछताछ आपने नहीं भेजी, तो इस ईमेल को अनदेखा करें।";

const block = ({ title, body, safeTitle, safe }, lang) => `
        <div lang="${lang}">
          <h1 style="margin:0 0 10px;font-size:21px;line-height:1.4;color:#10243a">${title}</h1>
          <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#334155">${body}</p>
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:12px 14px;font-size:14px;line-height:1.6;color:#92400e"><strong>${safeTitle}</strong><br>${safe}</div>
        </div>`;

export const buildItConfirmationEmail = () => {
  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fa"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #dbe3ea;font-family:'Segoe UI',Roboto,Arial,'Noto Sans Devanagari',sans-serif">
    <tr><td style="padding:20px 24px 16px">
      <div style="font-size:22px;font-weight:bold;letter-spacing:.5px;color:#1e293b">MITTAL <span style="color:#b45309">COLLECTIONS</span></div>
      <div style="font-size:12px;font-style:italic;color:#92400e">Technology Solutions for Businesses</div>
    </td></tr>
    <tr><td style="background:#10243a;padding:11px 24px;font-size:13px;font-weight:bold;letter-spacing:.8px;color:#5eead4">IT SERVICES</td></tr>
    <tr><td style="padding:28px 24px 8px">${block(COPY.en, "en")}
    </td></tr>
    <tr><td style="padding:16px 24px 8px"><div style="border-top:1px solid #dbe3ea;padding-top:24px">${block(COPY.hi, "hi")}</div></td></tr>
    <tr><td style="padding:18px 24px 28px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#0f766e;border-radius:8px"><a href="${IT_WHATSAPP_URL}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">Chat on WhatsApp</a></td></tr></table>
      <p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#334155">Email: <a href="mailto:${IT_ENQUIRY_DEFAULT_TO}" style="color:#0f766e">${IT_ENQUIRY_DEFAULT_TO}</a></p>
    </td></tr>
    <tr><td style="background:#10243a;padding:18px 24px;font-size:12px;line-height:1.7;color:#cbd5e1">
      <a href="${SITE}/it-services" style="color:#5eead4">IT Services</a> &nbsp;|&nbsp; <a href="${PRIVACY_URL}" style="color:#5eead4">Privacy Policy</a><br>
      ${IGNORE}
    </td></tr>
  </table>
</td></tr></table>`;

  const plain = ({ title, body, safeTitle, safe }) => [title, "", body, "", `${safeTitle}: ${safe}`];
  const text = [
    "MITTAL COLLECTIONS - IT Services",
    "",
    ...plain(COPY.en),
    "",
    ...plain(COPY.hi),
    "",
    `WhatsApp: ${IT_WHATSAPP_URL}`,
    `Email: ${IT_ENQUIRY_DEFAULT_TO}`,
    `Privacy Policy: ${PRIVACY_URL}`,
    "",
    IGNORE,
  ].join("\n");

  return { subject: "We received your enquiry – Mittal Collections IT Services", html, text };
};

// The Mail Log row that proves "accepted" is written just after the send, not before it. An address is held
// here meanwhile, so a burst of enquiries cannot slip several emails through. A failed send releases it.
const HOLD_MS = 60 * 1000;
const held = new Map(); // address -> time taken
const hold = (email) => {
  const now = Date.now();
  for (const [key, at] of held) if (now - at > HOLD_MS) held.delete(key);
  if (held.has(email)) return false;
  held.set(email, now);
  return true;
};

const confirmedRecently = (email) =>
  MailLog.exists({
    recipient: email,
    type: "it_enquiry_confirmation",
    status: "accepted",
    createdAt: { $gte: new Date(Date.now() - ONE_DAY_MS) },
  });

// Called only AFTER the enquiry is saved. Returns false when skipped: this address already had a confirmation
// ACCEPTED by the email service in the last 24 hours (an earlier enquiry alone, or a failed send, does not
// count). The skip is shown in Communication History. Throws if sending fails; the caller must catch.
export const sendItEnquiryConfirmation = async (doc) => {
  const email = doc.email;
  const skip = () => {
    logMailSkip({ sendId: `it-confirmation-${doc._id}`, type: "it_enquiry_confirmation", recipient: email, reasonCode: "RECENT_CONFIRMATION" });
    return false;
  };
  if (!hold(email)) return skip();
  try {
    if (await confirmedRecently(email)) {
      held.delete(email);
      return skip();
    }
    await sendEmail({ to: email, ...buildItConfirmationEmail(), meta: { type: "it_enquiry_confirmation" } });
    return true;
  } catch (error) {
    held.delete(email);
    throw error;
  }
};

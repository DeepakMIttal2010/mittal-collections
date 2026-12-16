import { toWhatsAppNumber } from "./whatsapp.js";

// WhatsApp enquiry for customers who are blocked by the UP-only delivery gate (2026-12-09).
// The message is only PRE-FILLED (the customer presses Send in WhatsApp). It asks for product
// information: it never mentions an order, a price or delivery, and it is not a way around the
// delivery check (Place Order and every eligibility rule are untouched).

// Names listed in one message (a checkout cart can hold many products).
export const ENQUIRY_MAX_ITEMS = 3;

// items: [{ name, quantity, url }]; pincode is left out when the customer has not entered one.
export const buildEnquiryMessage = ({ items = [], pincode } = {}) => {
  const listed = items.slice(0, ENQUIRY_MAX_ITEMS);
  const more = items.length - listed.length;
  const lines = ["Namaste Mittal Collections,", ""];

  if (listed.length === 1) {
    const [item] = listed;
    lines.push("Mujhe is product ke baare mein jaankari chahiye:", "");
    lines.push(`Product: *${item.name}*`, `Quantity: ${item.quantity}`);
    if (pincode) lines.push(`Mera PIN code: ${pincode}`);
    lines.push(`Product link: ${item.url}`);
  } else {
    lines.push("Mujhe in products ke baare mein jaankari chahiye:", "");
    for (const item of listed) {
      lines.push(`Product: *${item.name}* (Quantity: ${item.quantity})`, `Product link: ${item.url}`);
    }
    if (more > 0) lines.push(`aur ${more} aur`);
    if (pincode) lines.push("", `Mera PIN code: ${pincode}`);
  }

  lines.push("", "Kripya product ki details batayein. Dhanyavaad.");
  return lines.join("\n");
};

// null when there is no configured number or nothing to ask about: nothing is invented.
export const buildEnquiryUrl = ({ phone, items = [], pincode } = {}) => {
  if (!phone || items.length === 0) return null;
  const number = toWhatsAppNumber(phone);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(buildEnquiryMessage({ items, pincode }))}`;
};

// What the delivery API said about a PIN, for the product page's green WhatsApp button and the
// enquiry block: "serviceable" (verified UP PIN), "not_serviceable" (blocked by the UP-only gate),
// or "unknown" (invalid / could not be verified / the check failed).
export const pinStatusFromResponse = (response, { localDeliveryOnly = false } = {}) => {
  if (!response || !response.success) return "unknown";
  if (response.deliverable === false) {
    return response.reason === "not_serviceable" ? "not_serviceable" : "unknown";
  }
  if (!response.found) return "unknown";
  // A local-delivery-only product is not deliverable to a standard (non-express) area.
  if (localDeliveryOnly && !response.fastDelivery) return "unknown";
  return "serviceable";
};

// ---- Delivery confirmation enquiry (2026-12-16) -------------------------------------------------------
// Owner-approved wording, shown where the site cannot confirm delivery: a PIN outside UP
// (not_serviceable), a PIN whose state is ambiguous, or a local-only product on a UP PIN outside the
// express area. The message is only PRE-FILLED (the customer presses Send) and asks whether delivery can
// be arranged: it is an enquiry, never an order, and the delivery gate (server and Place Order) is
// unchanged. The disclaimer is shown next to the button.
export const DELIVERY_ENQUIRY_TEXT = Object.freeze({
  en: Object.freeze({
    message: "Delivery availability at your location needs confirmation. Please click the WhatsApp button to check whether delivery can be arranged for your PIN code.",
    button: "Confirm Delivery on WhatsApp",
    disclaimer: "A WhatsApp enquiry does not confirm delivery. Final delivery confirmation will be provided by us.",
  }),
  hi: Object.freeze({
    message: "आपके PIN code पर डिलीवरी की उपलब्धता की पुष्टि आवश्यक है। कृपया WhatsApp बटन पर क्लिक करके जानकारी प्राप्त करें।",
    button: "WhatsApp पर डिलीवरी कन्फर्म करें",
    disclaimer: "WhatsApp पर पूछताछ करने से डिलीवरी की पुष्टि नहीं होती। डिलीवरी की अंतिम पुष्टि हमारी ओर से की जाएगी।",
  }),
});

const clean = (value) => (typeof value === "string" ? value.trim() : "");

// "302001, Jaipur, Rajasthan" -- or just the PIN when the API gave no city/state.
const placeOf = ({ pincode, district, state }) => [pincode, clean(district), clean(state)].filter(Boolean).join(", ");

export const buildDeliveryEnquiryMessage = ({ items = [], pincode, district, state, language = "en" } = {}) => {
  const hi = language === "hi";
  const place = placeOf({ pincode, district, state });
  const listed = items.slice(0, ENQUIRY_MAX_ITEMS);
  const more = items.length - listed.length;
  const lines = [
    hi
      ? `नमस्ते Mittal Collections, मुझे PIN code ${place} पर डिलीवरी की उपलब्धता के बारे में जानकारी चाहिए।`
      : `Hello Mittal Collections, I want to enquire about delivery availability for PIN code ${place}.`,
    "",
  ];
  if (listed.length === 1) {
    const [item] = listed;
    lines.push(
      `${hi ? "प्रोडक्ट" : "Product"}: ${item.name}`,
      `${hi ? "मात्रा" : "Quantity"}: ${item.quantity}`,
      `${hi ? "लिंक" : "Link"}: ${item.url}`,
    );
  } else {
    for (const item of listed) {
      lines.push(`${hi ? "प्रोडक्ट" : "Product"}: ${item.name} (${hi ? "मात्रा" : "Quantity"}: ${item.quantity})`, `${hi ? "लिंक" : "Link"}: ${item.url}`);
    }
    if (more > 0) lines.push(hi ? `और ${more} और` : `and ${more} more`);
  }
  lines.push("", hi ? "कृपया बताएँ कि डिलीवरी की व्यवस्था हो सकती है या नहीं।" : "Please confirm whether delivery can be arranged.");
  return lines.join("\n");
};

// null without a configured number, a valid 6-digit PIN or a product: nothing is invented and WhatsApp
// never opens for an empty PIN.
export const buildDeliveryEnquiryUrl = ({ phone, items = [], pincode, district, state, language } = {}) => {
  if (!phone || items.length === 0 || !/^\d{6}$/.test(String(pincode || ""))) return null;
  const number = toWhatsAppNumber(phone);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(buildDeliveryEnquiryMessage({ items, pincode, district, state, language }))}`;
};

// Which delivery-check answers get the delivery-confirmation enquiry: outside UP (not_serviceable), an
// ambiguous state, or a local-only product on a UP PIN outside the express area. A PIN that could not be
// verified keeps its "try again" message; an invalid PIN keeps its validation message.
export const needsDeliveryConfirmation = (response, { localDeliveryOnly = false } = {}) => {
  if (!response || !response.success) return false;
  if (response.deliverable === false) return response.reason === "not_serviceable" || response.reason === "ambiguous";
  return Boolean(localDeliveryOnly && response.found && !response.fastDelivery);
};

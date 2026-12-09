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

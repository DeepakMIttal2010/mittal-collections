import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ENQUIRY_MAX_ITEMS,
  buildEnquiryMessage,
  buildEnquiryUrl,
  pinStatusFromResponse,
} from "../src/utils/whatsappEnquiry.js";

// WhatsApp enquiry for customers outside the UP delivery area (2026-12-09).
// The message is only PRE-FILLED (the customer presses Send); it asks for product information and
// never commits to an order, a price or delivery outside Uttar Pradesh.

const item = (name, quantity, url) => ({ name, quantity, url });
const URL_A = "https://www.mittalcollections.com/product/p1/royal-blue-bedsheet";

test("single product: exactly the approved message", () => {
  assert.equal(
    buildEnquiryMessage({ items: [item("Royal Blue Bedsheet", 2, URL_A)], pincode: "560001" }),
    [
      "Namaste Mittal Collections,",
      "",
      "Mujhe is product ke baare mein jaankari chahiye:",
      "",
      "Product: *Royal Blue Bedsheet*",
      "Quantity: 2",
      "Mera PIN code: 560001",
      "Product link: " + URL_A,
      "",
      "Kripya product ki details batayein. Dhanyavaad.",
    ].join("\n"),
  );
});

test("no PIN entered: the PIN line is left out (the 'Ask on WhatsApp' button)", () => {
  const msg = buildEnquiryMessage({ items: [item("Royal Blue Bedsheet", 1, URL_A)] });
  assert.ok(!msg.includes("PIN"), msg);
  assert.ok(msg.includes("Product: *Royal Blue Bedsheet*"));
});

test("it never commits to an order, a price or delivery", () => {
  const msg = buildEnquiryMessage({ items: [item("Bedsheet", 1, URL_A)], pincode: "560001" }).toLowerCase();
  for (const word of ["order", "₹", "price", "buy", "deliver", "kharid", "mrp"]) {
    assert.ok(!msg.includes(word), `message must not contain "${word}"`);
  }
});

test("several products (checkout cart): at most 3 names, then 'aur N aur'", () => {
  assert.equal(ENQUIRY_MAX_ITEMS, 3);
  const items = ["A", "B", "C", "D", "E"].map((n, i) => item(`Item ${n}`, i + 1, `${URL_A}-${n}`));
  const msg = buildEnquiryMessage({ items, pincode: "110001" });
  for (const n of ["A", "B", "C"]) assert.ok(msg.includes(`*Item ${n}*`), n);
  for (const n of ["D", "E"]) assert.ok(!msg.includes(`Item ${n}`), `${n} must not be listed`);
  assert.ok(msg.includes("aur 2 aur"), msg);
  assert.ok(msg.includes("Mera PIN code: 110001"));
  // exactly 3 names for exactly 3 items: no "aur" line
  assert.ok(!buildEnquiryMessage({ items: items.slice(0, 3), pincode: "1" }).includes("aur "));
});

test("the URL: configured number (10 digits get 91), text encoded, Hindi and special characters survive", () => {
  const name = "कॉटन बेडशीट & तकिया #1 *खास* ₹";
  const url = buildEnquiryUrl({ phone: "98765 43210", items: [item(name, 1, URL_A + "?a=1&b=2")], pincode: "560001" });
  assert.ok(url.startsWith("https://wa.me/919876543210?text="), url);
  assert.ok(!url.includes(" "), "must be fully encoded");
  const text = new URL(url).searchParams.get("text");
  assert.ok(text.includes(`Product: *${name}*`), text);
  assert.ok(text.includes("Product link: " + URL_A + "?a=1&b=2"));
  // a number that already has the country code is used as is
  assert.ok(buildEnquiryUrl({ phone: "+91 98765 43210", items: [item("x", 1, URL_A)] }).startsWith("https://wa.me/919876543210?text="));
});

test("no number configured: no link (nothing is invented)", () => {
  assert.equal(buildEnquiryUrl({ phone: "", items: [item("x", 1, URL_A)] }), null);
  assert.equal(buildEnquiryUrl({ phone: undefined, items: [item("x", 1, URL_A)] }), null);
  assert.equal(buildEnquiryUrl({ phone: "9876543210", items: [] }), null);
});

test("PIN status from the delivery API: only a verified serviceable PIN is 'serviceable'", () => {
  const s = pinStatusFromResponse;
  assert.equal(s({ success: true, found: true, deliverable: true, fastDelivery: true }), "serviceable");
  assert.equal(s({ success: true, found: true, deliverable: true, fastDelivery: false }), "serviceable");
  assert.equal(s({ success: true, deliverable: false, reason: "not_serviceable" }), "not_serviceable");
  for (const reason of ["ambiguous", "unverified", "invalid"]) {
    assert.equal(s({ success: true, deliverable: false, reason }), "unknown", reason);
  }
  assert.equal(s({ success: false }), "unknown");
  assert.equal(s(null), "unknown");
  // a product that is only delivered locally is not 'serviceable' for a standard (non-express) area
  assert.equal(s({ success: true, found: true, deliverable: true, fastDelivery: false }, { localDeliveryOnly: true }), "unknown");
  assert.equal(s({ success: true, found: true, deliverable: true, fastDelivery: true }, { localDeliveryOnly: true }), "serviceable");
});

// ---- Delivery confirmation enquiry (2026-12-16, owner-approved wording) ----------------------------
// Shown for a PIN outside UP (not_serviceable), a PIN whose state is ambiguous, and a local-only product
// on a UP PIN outside the express area. Pre-filled only: the customer presses Send. It is an enquiry,
// never an order, and the site's delivery gate is unchanged.
import {
  DELIVERY_ENQUIRY_TEXT,
  buildDeliveryEnquiryMessage,
  buildDeliveryEnquiryUrl,
  needsDeliveryConfirmation,
} from "../src/utils/whatsappEnquiry.js";

const ONE = [item("Royal Blue Bedsheet", 2, URL_A)];

test("delivery enquiry: the approved on-page wording, exactly (EN + HI)", () => {
  assert.deepEqual(DELIVERY_ENQUIRY_TEXT.en, {
    message: "Delivery availability at your location needs confirmation. Please click the WhatsApp button to check whether delivery can be arranged for your PIN code.",
    button: "Confirm Delivery on WhatsApp",
    disclaimer: "A WhatsApp enquiry does not confirm delivery. Final delivery confirmation will be provided by us.",
  });
  assert.deepEqual(DELIVERY_ENQUIRY_TEXT.hi, {
    message: "आपके PIN code पर डिलीवरी की उपलब्धता की पुष्टि आवश्यक है। कृपया WhatsApp बटन पर क्लिक करके जानकारी प्राप्त करें।",
    button: "WhatsApp पर डिलीवरी कन्फर्म करें",
    disclaimer: "WhatsApp पर पूछताछ करने से डिलीवरी की पुष्टि नहीं होती। डिलीवरी की अंतिम पुष्टि हमारी ओर से की जाएगी।",
  });
});

test("delivery enquiry message (EN): PIN, city, state, product, quantity, link; an enquiry, not an order", () => {
  assert.equal(
    buildDeliveryEnquiryMessage({ items: ONE, pincode: "302001", district: "Jaipur", state: "Rajasthan", language: "en" }),
    [
      "Hello Mittal Collections, I want to enquire about delivery availability for PIN code 302001, Jaipur, Rajasthan.",
      "",
      "Product: Royal Blue Bedsheet",
      "Quantity: 2",
      "Link: " + URL_A,
      "",
      "Please confirm whether delivery can be arranged.",
    ].join("\n"),
  );
});

test("delivery enquiry message (HI)", () => {
  assert.equal(
    buildDeliveryEnquiryMessage({ items: [item("रॉयल ब्लू बेडशीट", 1, URL_A)], pincode: "110001", district: "Central Delhi", state: "Delhi", language: "hi" }),
    [
      "नमस्ते Mittal Collections, मुझे PIN code 110001, Central Delhi, Delhi पर डिलीवरी की उपलब्धता के बारे में जानकारी चाहिए।",
      "",
      "प्रोडक्ट: रॉयल ब्लू बेडशीट",
      "मात्रा: 1",
      "लिंक: " + URL_A,
      "",
      "कृपया बताएँ कि डिलीवरी की व्यवस्था हो सकती है या नहीं।",
    ].join("\n"),
  );
});

test("delivery enquiry message: no city/state from the API -> PIN only; only one of them -> that one", () => {
  const first = (m) => m.split("\n")[0];
  assert.equal(
    first(buildDeliveryEnquiryMessage({ items: ONE, pincode: "131001", language: "en" })),
    "Hello Mittal Collections, I want to enquire about delivery availability for PIN code 131001.",
  );
  assert.ok(first(buildDeliveryEnquiryMessage({ items: ONE, pincode: "131001", state: "Haryana", language: "en" })).endsWith("PIN code 131001, Haryana."));
  assert.ok(first(buildDeliveryEnquiryMessage({ items: ONE, pincode: "131001", district: " ", state: "", language: "en" })).endsWith("PIN code 131001."));
});

test("delivery enquiry message: several products -> at most 3, then 'and N more' / 'और N और'", () => {
  const items = ["A", "B", "C", "D"].map((n, i) => item(`Item ${n}`, i + 1, `${URL_A}-${n}`));
  const en = buildDeliveryEnquiryMessage({ items, pincode: "302001", language: "en" });
  for (const n of ["A", "B", "C"]) assert.ok(en.includes(`Product: Item ${n} (Quantity: `), n);
  assert.ok(!en.includes("Item D"));
  assert.ok(en.includes("and 1 more"), en);
  const hi = buildDeliveryEnquiryMessage({ items, pincode: "302001", language: "hi" });
  assert.ok(hi.includes("और 1 और"), hi);
});

test("delivery enquiry message: never an order, a price or a delivery promise", () => {
  const msg = buildDeliveryEnquiryMessage({ items: ONE, pincode: "302001", district: "Jaipur", state: "Rajasthan", language: "en" }).toLowerCase();
  for (const word of ["i want to order", "place order", "₹", "price", "delivery is available", "please deliver"]) {
    assert.ok(!msg.includes(word), `must not contain "${word}"`);
  }
});

test("delivery enquiry URL: configured number only, fully encoded, needs a valid PIN", () => {
  const url = buildDeliveryEnquiryUrl({ phone: "98765 43210", items: [item("कॉटन & #1", 1, URL_A + "?a=1&b=2")], pincode: "302001", district: "Jaipur", state: "Rajasthan", language: "hi" });
  assert.ok(url.startsWith("https://wa.me/919876543210?text="), url);
  assert.ok(!url.includes(" "));
  const text = new URL(url).searchParams.get("text");
  assert.ok(text.includes("प्रोडक्ट: कॉटन & #1"), text);
  assert.ok(text.includes("लिंक: " + URL_A + "?a=1&b=2"));
  assert.equal(buildDeliveryEnquiryUrl({ phone: "", items: ONE, pincode: "302001" }), null);
  assert.equal(buildDeliveryEnquiryUrl({ phone: "9876543210", items: ONE, pincode: "" }), null);
  assert.equal(buildDeliveryEnquiryUrl({ phone: "9876543210", items: ONE, pincode: "30200" }), null);
  assert.equal(buildDeliveryEnquiryUrl({ phone: "9876543210", items: [], pincode: "302001" }), null);
});

test("which PIN results get the delivery confirmation option", () => {
  const n = needsDeliveryConfirmation;
  // outside UP, and a PIN whose state is ambiguous
  assert.equal(n({ success: true, deliverable: false, reason: "not_serviceable" }), true);
  assert.equal(n({ success: true, deliverable: false, reason: "ambiguous" }), true);
  // could not be verified / invalid / failed check: retry message stays, no WhatsApp
  for (const reason of ["unverified", "invalid"]) assert.equal(n({ success: true, deliverable: false, reason }), false, reason);
  assert.equal(n({ success: false }), false);
  assert.equal(n(null), false);
  // a serviceable UP PIN: delivery available, no enquiry
  assert.equal(n({ success: true, found: true, deliverable: true, fastDelivery: false }), false);
  assert.equal(n({ success: true, found: true, deliverable: true, fastDelivery: true }), false);
  // a local-only product on a UP PIN outside the express area: enquiry
  assert.equal(n({ success: true, found: true, deliverable: true, fastDelivery: false }, { localDeliveryOnly: true }), true);
  assert.equal(n({ success: true, found: true, deliverable: true, fastDelivery: true }, { localDeliveryOnly: true }), false);
});

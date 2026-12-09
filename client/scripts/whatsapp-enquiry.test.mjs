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

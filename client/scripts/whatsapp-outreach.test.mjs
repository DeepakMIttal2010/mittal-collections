// WhatsApp outreach (owner-approved design v2, 2026-12-09): a WhatsApp link next
// to an abandoned cart and next to a customer who has not bought yet. The admin
// reads the message in WhatsApp and presses Send there; nothing is sent by the site.
//   node --test scripts/whatsapp-outreach.test.mjs
//
// utils/whatsappMessages.js (existing file) gains:
//   OUTREACH_TYPES                    ["abandoned_cart", "never_ordered"]
//   buildWhatsappMessage({ type, language, name, items, value })   for those types
//   hasCartWhatsapp(cart)             logged-in, number known, reminders not turned off
//   whatsappLinkForCart(cart, language?)      -> wa.me link | null
//   hasCustomerWhatsapp(customer)     number known, reminders not turned off, activeOrders === 0
//   whatsappLinkForCustomer(customer, language?) -> wa.me link | null
//   outreachOffReason(kind, row)      short reason for the disabled button
// utils/customerFilters.js (new):
//   filterCustomers(customers, { search, noPurchase, validMobile })
//   hadCancelledOrder(customer)
// The messages carry NO link at all (no /cart, no product link), no reward,
// no password / OTP / token, and never the customer's email or mobile.
import test from "node:test";
import assert from "node:assert/strict";

import * as W from "../src/utils/whatsappMessages.js";
// (namespace import + destructuring: a function that does not exist yet fails
// only its own tests, instead of failing the whole file at import time)
const {
  OUTREACH_TYPES,
  buildWhatsappMessage,
  hasCartWhatsapp,
  whatsappLinkForCart,
  hasCustomerWhatsapp,
  whatsappLinkForCustomer,
  outreachOffReason,
} = W;
const F = await import("../src/utils/customerFilters.js").catch(() => ({}));
const { filterCustomers, hadCancelledOrder } = F;

const ITEMS = [
  { name: "Beige Giraffe Mink Blanket", quantity: 1, price: 1600 },
  { name: "Reversible Dohar", quantity: 2, price: 765 },
  { name: "Floral Bedsheet", quantity: 1, price: 1170 },
];

const cart = (over = {}) => ({
  _id: "c1",
  name: "Asha Verma",
  email: "asha@example.invalid",
  mobile: "9876543210",
  items: ITEMS,
  value: 12000,
  reminderSent: false,
  reminderEmailsOptOut: false,
  whatsapp: { phone: "919876543210", language: "hi" },
  ...over,
});

const customer = (over = {}) => ({
  _id: "u1",
  name: "Asha Verma",
  email: "asha@example.invalid",
  mobile: "9876543210",
  totalOrders: 0,
  activeOrders: 0,
  cancelledOrders: 0,
  reminderEmailsOptOut: false,
  whatsapp: { phone: "919876543210", language: "en" },
  ...over,
});

const msg = (type, language, extra = {}) =>
  buildWhatsappMessage({ type, language, name: "Asha Verma", items: ITEMS, value: 12000, ...extra });

const everyOutreach = () => {
  const out = [];
  for (const type of OUTREACH_TYPES) for (const language of ["hi", "en"]) out.push({ type, language, message: msg(type, language) });
  return out;
};

test("O-C1. there are two outreach types, and each has a Hindi and an English message", () => {
  assert.deepEqual([...OUTREACH_TYPES].sort(), ["abandoned_cart", "never_ordered"]);
  for (const { type, language, message } of everyOutreach()) {
    assert.equal(typeof message, "string", `${type}/${language}`);
    assert.ok(message.trim().length > 20, `${type}/${language}`);
  }
});

test("O-C2. every message greets by name (जी in Hindi) and names the shop", () => {
  for (const { type, language, message } of everyOutreach()) {
    assert.match(message, /Mittal Collections/, `${type}/${language}`);
    if (language === "hi") assert.match(message, /Asha Verma जी/, `${type}/hi`);
    else assert.match(message, /Hello Asha Verma|Hi Asha Verma|Dear Asha Verma/, `${type}/en`);
  }
});

test("O-C3. the abandoned-cart message names the first item, the extra items and the value", () => {
  for (const language of ["hi", "en"]) {
    const message = msg("abandoned_cart", language);
    assert.match(message, /Beige Giraffe Mink Blanket/, language);
    assert.match(message, /\+2/, `${language}: two more items`);
    assert.match(message, /₹12,000/, `${language}: value with Indian grouping`);
  }
});

test("O-C4. one item gives no '+N'; no items or no value does not print undefined/null/NaN", () => {
  const one = buildWhatsappMessage({ type: "abandoned_cart", language: "en", name: "Asha", items: [ITEMS[0]], value: 1600 });
  assert.doesNotMatch(one, /\+\d/);
  assert.match(one, /₹1,600/);
  for (const language of ["hi", "en"]) {
    for (const odd of [{ items: [], value: 0 }, { items: undefined, value: undefined }, { items: null, value: null }]) {
      const message = buildWhatsappMessage({ type: "abandoned_cart", language, name: "", ...odd });
      assert.equal(typeof message, "string");
      assert.doesNotMatch(message, /undefined|null|NaN|₹0\b/, `${language} ${JSON.stringify(odd)}`);
    }
  }
});

test("O-C5. NO link at all in these messages: no /cart, no product link, no website", () => {
  for (const { type, language, message } of everyOutreach()) {
    assert.doesNotMatch(message, /https?:|www\.|\/cart|mittalcollections\.com|\.com\b/i, `${type}/${language}`);
  }
});

test("O-C6. no reward, discount, free gift or cashback promise", () => {
  for (const { type, language, message } of everyOutreach()) {
    assert.doesNotMatch(message, /reward|discount|offer|free|cashback|gift|coupon|इनाम|छूट|ऑफर|मुफ़्त|मुफ्त|कैशबैक|कूपन/i, `${type}/${language}`);
  }
});

test("O-C7. no password, OTP, token or secret-looking number, and never the email or mobile", () => {
  for (const { type, language, message } of everyOutreach()) {
    assert.doesNotMatch(message, /password|otp|token|reset|पासवर्ड|ओटीपी/i, `${type}/${language}`);
    assert.doesNotMatch(message, /\b\d{4,8}\b/, `${type}/${language}: a bare digit run looks like a code`);
    assert.doesNotMatch(message, /@|\b[6-9]\d{9}\b|\b91[6-9]\d{9}\b/, `${type}/${language}`);
  }
});

test("O-C8. the never-ordered message mentions the account and says nothing about orders, cancelling or payment", () => {
  for (const language of ["hi", "en"]) {
    const message = msg("never_ordered", language);
    assert.match(message, language === "hi" ? /अकाउंट/ : /account/i);
    assert.doesNotMatch(message, /cancel|रद्द|refund|रिफंड|failed|असफल|payment|पेमेंट|भुगतान|abandon|cart|कार्ट/i, language);
  }
});

test("O-C9. an unknown language falls back to English", () => {
  const message = buildWhatsappMessage({ type: "never_ordered", language: "fr", name: "Asha" });
  assert.match(message, /Hello|Hi|Dear/);
});

test("O-C10. hasCartWhatsapp is true for a logged-in cart with a number and reminders on", () => {
  assert.equal(hasCartWhatsapp(cart()), true);
});

test("O-C11. hasCartWhatsapp is false for a guest (no whatsapp), a missing field, or reminders turned off", () => {
  assert.equal(hasCartWhatsapp(cart({ whatsapp: null })), false);
  assert.equal(hasCartWhatsapp(cart({ whatsapp: undefined })), false);
  assert.equal(hasCartWhatsapp(cart({ reminderEmailsOptOut: true })), false);
  assert.equal(hasCartWhatsapp(null), false);
});

test("O-C12. a cart whose reminder email was already sent still has its button (the admin just sees the badge)", () => {
  assert.equal(hasCartWhatsapp(cart({ reminderSent: true })), true);
});

test("O-C13. whatsappLinkForCart builds a wa.me link with the cart's own language; the language can be switched", () => {
  const hi = whatsappLinkForCart(cart());
  const en = whatsappLinkForCart(cart(), "en");
  assert.match(hi, /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.match(new URL(hi).searchParams.get("text"), /जी/);
  assert.match(new URL(en).searchParams.get("text"), /Hello|Hi|Dear/);
  assert.match(new URL(en).searchParams.get("text"), /Beige Giraffe Mink Blanket/);
  assert.match(new URL(en).searchParams.get("text"), /₹12,000/);
});

test("O-C14. whatsappLinkForCart gives null when there is no button for the cart", () => {
  assert.equal(whatsappLinkForCart(cart({ whatsapp: null })), null);
  assert.equal(whatsappLinkForCart(cart({ reminderEmailsOptOut: true })), null);
});

test("O-C15. hasCustomerWhatsapp is true only for a customer with a number, reminders on and NO purchase yet", () => {
  assert.equal(hasCustomerWhatsapp(customer()), true);
  assert.equal(hasCustomerWhatsapp(customer({ activeOrders: 0, cancelledOrders: 2, totalOrders: 2 })), true, "only cancelled orders still counts as no purchase");
  assert.equal(hasCustomerWhatsapp(customer({ activeOrders: 1, totalOrders: 1 })), false, "already bought");
  assert.equal(hasCustomerWhatsapp(customer({ activeOrders: undefined })), false, "an older server answer: do not guess");
  assert.equal(hasCustomerWhatsapp(customer({ whatsapp: null })), false);
  assert.equal(hasCustomerWhatsapp(customer({ reminderEmailsOptOut: true })), false);
});

test("O-C16. whatsappLinkForCustomer builds the never-ordered link in the customer's language, switchable", () => {
  const en = whatsappLinkForCustomer(customer());
  const hi = whatsappLinkForCustomer(customer(), "hi");
  assert.match(en, /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.match(new URL(en).searchParams.get("text"), /Hello|Hi|Dear/);
  assert.match(new URL(hi).searchParams.get("text"), /जी/);
  assert.equal(whatsappLinkForCustomer(customer({ activeOrders: 3 })), null);
});

test("O-C17. outreachOffReason explains each disabled button in plain words", () => {
  assert.match(outreachOffReason("cart", cart({ whatsapp: null })), /guest|mobile/i);
  assert.match(outreachOffReason("cart", cart({ reminderEmailsOptOut: true })), /turned off|opted/i);
  assert.match(outreachOffReason("customer", customer({ activeOrders: 2 })), /already|bought|purchase/i);
  assert.match(outreachOffReason("customer", customer({ whatsapp: null })), /mobile/i);
  assert.match(outreachOffReason("customer", customer({ reminderEmailsOptOut: true })), /turned off|opted/i);
});

// ---- customer filters ----
const LIST = [
  customer({ _id: "a", name: "Asha Verma", email: "asha@example.invalid", mobile: "9876543210", activeOrders: 0, whatsapp: { phone: "919876543210", language: "en" } }),
  customer({ _id: "b", name: "Bela Shah", email: "bela@example.invalid", mobile: "9876500000", activeOrders: 2, totalOrders: 2, whatsapp: { phone: "919876500000", language: "en" } }),
  customer({ _id: "c", name: "Chitra Rao", email: "chitra@example.invalid", mobile: "12345", activeOrders: 0, whatsapp: null }),
  // a Google sign-up: no mobile at all
  { _id: "d", name: "Dev Google", email: "dev@example.invalid", totalOrders: 0, activeOrders: 0, cancelledOrders: 0, whatsapp: null },
];

test("O-C18. no filter returns everyone in the same order", () => {
  assert.deepEqual(filterCustomers(LIST, {}).map((c) => c._id), ["a", "b", "c", "d"]);
  assert.deepEqual(filterCustomers(LIST).map((c) => c._id), ["a", "b", "c", "d"]);
});

test("O-C19. 'No purchase yet' keeps only customers with activeOrders 0", () => {
  assert.deepEqual(filterCustomers(LIST, { noPurchase: true }).map((c) => c._id), ["a", "c", "d"]);
});

test("O-C20. 'No purchase yet' does not guess when the server did not send activeOrders", () => {
  const old = [{ _id: "x", name: "Old", email: "o@example.invalid", mobile: "9876543210", totalOrders: 0 }];
  assert.deepEqual(filterCustomers(old, { noPurchase: true }), []);
});

test("O-C21. 'Valid mobile' keeps only customers the server gave a WhatsApp number", () => {
  assert.deepEqual(filterCustomers(LIST, { validMobile: true }).map((c) => c._id), ["a", "b"]);
});

test("O-C22. both filters together are an AND", () => {
  assert.deepEqual(filterCustomers(LIST, { noPurchase: true, validMobile: true }).map((c) => c._id), ["a"]);
});

test("O-C23. search matches name, email or mobile, case-insensitively", () => {
  assert.deepEqual(filterCustomers(LIST, { search: "BELA" }).map((c) => c._id), ["b"]);
  assert.deepEqual(filterCustomers(LIST, { search: "chitra@" }).map((c) => c._id), ["c"]);
  assert.deepEqual(filterCustomers(LIST, { search: "98765" }).map((c) => c._id), ["a", "b"]);
});

test("O-C24. search never throws for a customer with no mobile (a Google sign-up), no email or no name", () => {
  const odd = [...LIST, { _id: "e", totalOrders: 0, activeOrders: 0, whatsapp: null }];
  assert.doesNotThrow(() => filterCustomers(odd, { search: "zzz" }));
  assert.deepEqual(filterCustomers(odd, { search: "dev" }).map((c) => c._id), ["d"]);
  assert.deepEqual(filterCustomers(odd, { search: "zzz" }), []);
});

test("O-C25. search and the filters work together", () => {
  assert.deepEqual(filterCustomers(LIST, { search: "asha", noPurchase: true, validMobile: true }).map((c) => c._id), ["a"]);
  assert.deepEqual(filterCustomers(LIST, { search: "bela", noPurchase: true }), []);
});

test("O-C26. filterCustomers does not change the list it is given", () => {
  const copy = JSON.stringify(LIST);
  filterCustomers(LIST, { noPurchase: true, validMobile: true, search: "a" });
  assert.equal(JSON.stringify(LIST), copy);
});

test("O-C27. hadCancelledOrder is true only when cancelledOrders is above zero", () => {
  assert.equal(hadCancelledOrder(customer({ cancelledOrders: 1 })), true);
  assert.equal(hadCancelledOrder(customer({ cancelledOrders: 0 })), false);
  assert.equal(hadCancelledOrder({ _id: "z" }), false);
});

// ---- Step 3 survivors closed (owner-approved 2026-12-09, tests only) ----
// The server's contract for a number is exactly "91" + 10 digits starting 6-9.
// The client is a second guard: anything else gives a disabled button, never a
// broken or wrong chat.
const BAD_NUMBERS = ["12345", "915876543210", "9198765432101", "91987654321", "", "abc", null, undefined];

test("O-C28. a number that is not 91 + a 10-digit mobile gives no button and no link (carts and customers)", () => {
  for (const phone of BAD_NUMBERS) {
    const whatsapp = { phone, language: "en" };
    assert.equal(hasCartWhatsapp(cart({ whatsapp })), false, `cart ${JSON.stringify(phone)}`);
    assert.equal(whatsappLinkForCart(cart({ whatsapp })), null, `cart link ${JSON.stringify(phone)}`);
    assert.equal(hasCustomerWhatsapp(customer({ whatsapp })), false, `customer ${JSON.stringify(phone)}`);
    assert.equal(whatsappLinkForCustomer(customer({ whatsapp })), null, `customer link ${JSON.stringify(phone)}`);
  }
  // and the contract number itself is accepted
  const ok = { phone: "919876543210", language: "en" };
  assert.equal(hasCartWhatsapp(cart({ whatsapp: ok })), true);
  assert.equal(hasCustomerWhatsapp(customer({ whatsapp: ok })), true);
});

test("O-C29. the 'more items' words are in the customer's language: '+2 और' in Hindi, '+2 more' in English", () => {
  assert.match(msg("abandoned_cart", "hi"), /\+2 और/);
  assert.doesNotMatch(msg("abandoned_cart", "hi"), /\+2 more/);
  assert.match(msg("abandoned_cart", "en"), /\+2 more/);
  assert.doesNotMatch(msg("abandoned_cart", "en"), /\+2 और/);
});

test("O-C30. amounts use Indian grouping (lakhs and crores), not 150,000", () => {
  assert.match(msg("abandoned_cart", "en", { value: 150000 }), /₹1,50,000/);
  assert.match(msg("abandoned_cart", "hi", { value: 1250000 }), /₹12,50,000/);
  assert.match(msg("abandoned_cart", "en", { value: 1639 }), /₹1,639/);
  assert.doesNotMatch(msg("abandoned_cart", "en", { value: 150000 }), /150,000/);
});

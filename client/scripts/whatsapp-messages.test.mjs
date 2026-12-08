// WhatsApp click-to-chat (owner-approved design 2026-12-07): the admin clicks
// a button next to an email and WhatsApp opens with a ready, editable message.
// Nothing is sent automatically. This file tests the pure message builder.
//   node --test scripts/whatsapp-messages.test.mjs
//
// utils/whatsappMessages.js exports:
//   WHATSAPP_TYPES        email types that get a draft
//   hasWhatsappDraft(row) true when this email row may get a WhatsApp button
//   buildWhatsappMessage({ type, language, name, orderRef, reasonCode, notice }) -> string | null
//   buildWhatsappLink(phone, message) -> "https://wa.me/<phone>?text=<urlencoded>"
//   whatsappLinkForRow(row, language?) -> link | null   (language defaults to row.whatsapp.language)
import test from "node:test";
import assert from "node:assert/strict";

import {
  WHATSAPP_TYPES,
  hasWhatsappDraft,
  buildWhatsappMessage,
  buildWhatsappLink,
  whatsappLinkForRow,
} from "../src/utils/whatsappMessages.js";

const SAFE_DISCLAIMER_HI = /पासवर्ड|OTP/;
const ORDER = "6b15140000000000000000a1"; // short ref = last 8 -> 000000A1

const row = (over = {}) => ({
  id: "r1",
  audience: "customer",
  type: "order_status",
  status: "accepted",
  reasonCode: null,
  notice: null,
  customer: { id: "c1", name: "Asha Verma", email: "asha@example.invalid" },
  order: { id: ORDER, ref: "000000A1" },
  whatsapp: { phone: "919876543210", language: "hi" },
  ...over,
});

const everyDraft = () => {
  const out = [];
  for (const type of WHATSAPP_TYPES) {
    for (const language of ["hi", "en"]) {
      out.push({ type, language, message: buildWhatsappMessage({ type, language, name: "Asha Verma", orderRef: "000000A1" }) });
    }
  }
  return out;
};

test("T1. drafts exist for the order, payment, return, review, loyalty, cart and welcome emails", () => {
  for (const type of [
    "order_confirmation", "order_status", "payment_reminder", "return_status",
    "review_request", "loyalty_expiry", "cart_reminder", "welcome",
  ]) {
    assert.ok(WHATSAPP_TYPES.includes(type), `${type} should have a draft`);
  }
});

test("T2. every draft exists in both Hindi and English and is not empty", () => {
  for (const { type, language, message } of everyDraft()) {
    assert.equal(typeof message, "string", `${type}/${language}`);
    assert.ok(message.trim().length > 20, `${type}/${language} too short`);
  }
});

test("T3. Hindi drafts greet with 'जी' and use the name; English drafts say Hello and use the name", () => {
  for (const { type, language, message } of everyDraft()) {
    if (language === "hi") assert.match(message, /Asha Verma जी/, `${type}`);
    else assert.match(message, /Hello Asha Verma|Hi Asha Verma|Dear Asha Verma/, `${type}`);
  }
});

test("T4. order messages show the short order reference (last 8 characters), not the full id", () => {
  for (const type of ["order_confirmation", "order_status", "payment_reminder", "return_status"]) {
    const message = buildWhatsappMessage({ type, language: "en", name: "Asha", orderRef: "000000A1" });
    assert.match(message, /000000A1/, type);
    assert.doesNotMatch(message, new RegExp(ORDER), type);
  }
});

test("T5. every message carries the shop name so the customer knows who is writing", () => {
  for (const { type, language, message } of everyDraft()) {
    assert.match(message, /Mittal Collections/, `${type}/${language}`);
  }
});

test("T6. no draft promises a reward, a discount or free points", () => {
  for (const { type, language, message } of everyDraft()) {
    assert.doesNotMatch(message, /reward|discount|free points|cashback|gift|इनाम|छूट|मुफ़्त|मुफ्त|कैशबैक/i, `${type}/${language}`);
  }
});

test("T7. the payment wording is neutral: it never says 'paid', 'failed', 'refunded' or accuses the customer", () => {
  for (const language of ["hi", "en"]) {
    const message = buildWhatsappMessage({ type: "payment_reminder", language, name: "Asha", orderRef: "000000A1" });
    assert.doesNotMatch(message, /\bpaid\b|failed|refund|fraud|cheat|भुगतान हो चुका|असफल|रिफंड|धोखा/i, language);
  }
});

test("T8. no message ever contains a password, an OTP, a reset link or a token", () => {
  for (const { type, language, message } of everyDraft()) {
    // (the order ref 000000A1 is letters+digits, so a bare 4-8 digit run is a code)
    assert.doesNotMatch(message, /\b\d{4,8}\b/, `${type}/${language}: looks like a code`);
    assert.doesNotMatch(message, /reset-password|resetToken|token=|\/reset|otp=|key=/i, `${type}/${language}`);
    const urls = message.match(/https?:\/\/\S+/g) || [];
    for (const url of urls) assert.match(url, /^https?:\/\/(www\.)?mittalcollections\.com(\/|$)/, `${type}/${language}: ${url}`);
  }
});

test("T9. the message never contains the customer's email, mobile or the other person's details", () => {
  for (const { type, language, message } of everyDraft()) {
    assert.doesNotMatch(message, /@|\b[6-9]\d{9}\b|\b91[6-9]\d{9}\b/, `${type}/${language}`);
  }
});

test("T10. password_reset and password_changed get the one fixed safe note only: never share password or OTP", () => {
  for (const type of ["password_reset", "password_changed"]) {
    if (!WHATSAPP_TYPES.includes(type)) continue; // allowed to have no button at all
    for (const language of ["hi", "en"]) {
      const message = buildWhatsappMessage({ type, language, name: "Asha", orderRef: null });
      if (language === "hi") assert.match(message, SAFE_DISCLAIMER_HI);
      assert.match(message, /never|कभी नहीं|किसी के साथ साझा न/i);
      assert.doesNotMatch(message, /https?:\/\//);
    }
  }
});

test("T11. otp and every admin_* type have no draft (not a customer message, or a secret)", () => {
  for (const type of ["otp", "admin_otp_alert", "admin_payment_review", "admin_return_new", "admin_ticket_new", "admin_question_new", "admin_review_copy", "admin_compose", "newsletter", "other"]) {
    assert.equal(WHATSAPP_TYPES.includes(type), false, type);
    assert.equal(buildWhatsappMessage({ type, language: "en", name: "Asha", orderRef: null }), null, type);
  }
});

test("T12. an unknown language or a missing name still gives a safe message, not a crash or 'undefined'", () => {
  const noName = buildWhatsappMessage({ type: "order_status", language: "hi", name: "", orderRef: "000000A1" });
  assert.equal(typeof noName, "string");
  assert.doesNotMatch(noName, /undefined|null|NaN/);
  const odd = buildWhatsappMessage({ type: "order_status", language: "fr", name: "Asha", orderRef: "000000A1" });
  assert.equal(typeof odd, "string"); // falls back to English
  assert.doesNotMatch(odd, /undefined|null|NaN/);
});

test("T13. an order message without an order reference does not print 'undefined' or an empty ref", () => {
  const message = buildWhatsappMessage({ type: "order_status", language: "en", name: "Asha", orderRef: null });
  assert.doesNotMatch(message, /undefined|null|#\s|\(\s*\)/);
});

test("T14. the link is https://wa.me/<number>?text=<encoded message> and round-trips the text", () => {
  const message = "नमस्ते Asha जी & friends? 100% = ok\nline two";
  const link = buildWhatsappLink("919876543210", message);
  assert.match(link, /^https:\/\/wa\.me\/919876543210\?text=/);
  const text = new URL(link).searchParams.get("text");
  assert.equal(text, message);
  assert.doesNotMatch(link.split("?text=")[1], /[ \n&]/);
});

test("T15. the link refuses a number that is not 91 + 10 digits (no wrong chat opens)", () => {
  for (const bad of [null, undefined, "", "9876543210", "+919876543210", "91 9876543210", "919876543210/../x", "9198765432", "5198765432100"]) {
    assert.equal(buildWhatsappLink(bad, "hello"), null, String(bad));
  }
});

test("T16. the link contains only wa.me, the number and the text: no api.whatsapp, no extra parameters", () => {
  const link = buildWhatsappLink("919876543210", "hello");
  assert.equal(new URL(link).origin, "https://wa.me");
  assert.deepEqual([...new URL(link).searchParams.keys()], ["text"]);
});

test("T17. hasWhatsappDraft: customer rows with a number and a drafted type", () => {
  assert.equal(hasWhatsappDraft(row()), true);
  assert.equal(hasWhatsappDraft(row({ type: "welcome", order: null })), true);
});

test("T18. hasWhatsappDraft is false for admin copies, otp, admin_* types and rows with no number", () => {
  assert.equal(hasWhatsappDraft(row({ audience: "admin", type: "admin_review_copy" })), false);
  assert.equal(hasWhatsappDraft(row({ type: "otp" })), false);
  assert.equal(hasWhatsappDraft(row({ type: "admin_payment_review" })), false);
  assert.equal(hasWhatsappDraft(row({ whatsapp: null })), false);
  assert.equal(hasWhatsappDraft(row({ customer: null, whatsapp: null })), false);
});

test("T19. hasWhatsappDraft is false when the customer opted out of reminders (OPTED_OUT)", () => {
  assert.equal(hasWhatsappDraft(row({ status: "skipped", reasonCode: "OPTED_OUT", type: "review_request", notice: "request" })), false);
});

test("T20. hasWhatsappDraft stays true for NO_EMAIL (the customer can only be reached on WhatsApp)", () => {
  assert.equal(hasWhatsappDraft(row({ status: "skipped", reasonCode: "NO_EMAIL", type: "loyalty_expiry", order: null })), true);
});

test("T21. hasWhatsappDraft is false when nothing is left to ask (NO_ELIGIBLE_ITEM)", () => {
  assert.equal(hasWhatsappDraft(row({ status: "skipped", reasonCode: "NO_ELIGIBLE_ITEM", type: "review_request", notice: "request" })), false);
});

test("T22. whatsappLinkForRow builds the wa.me link with the row's own language, and the language can be switched", () => {
  const hi = whatsappLinkForRow(row());
  const en = whatsappLinkForRow(row(), "en");
  assert.match(hi, /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.match(new URL(hi).searchParams.get("text"), /जी/);
  assert.match(new URL(en).searchParams.get("text"), /Hello|Hi|Dear/);
  assert.notEqual(hi, en);
});

test("T23. whatsappLinkForRow gives null when there is no button for the row", () => {
  assert.equal(whatsappLinkForRow(row({ whatsapp: null })), null);
  assert.equal(whatsappLinkForRow(row({ type: "otp" })), null);
  assert.equal(whatsappLinkForRow(row({ audience: "admin" })), null);
});

test("T24. the draft uses the order ref from the row, never the customer's email or mobile", () => {
  const link = whatsappLinkForRow(row(), "en");
  const text = new URL(link).searchParams.get("text");
  assert.match(text, /000000A1/);
  assert.doesNotMatch(text, /asha@example\.invalid|9876543210/);
});

// ---- Step 3 gap closure (owner-approved 2026-12-08, tests only) ----
test("T25. every skipped reason except NO_EMAIL keeps the button off, including CLAIM_UNCONFIRMED and CONCURRENT_CLAIM", () => {
  for (const reasonCode of ["OPTED_OUT", "NO_ELIGIBLE_ITEM", "CLAIM_UNCONFIRMED", "CONCURRENT_CLAIM"]) {
    assert.equal(
      hasWhatsappDraft(row({ status: "skipped", reasonCode, type: "review_request", notice: "request" })),
      false,
      reasonCode,
    );
    assert.equal(whatsappLinkForRow(row({ status: "skipped", reasonCode, type: "review_request", notice: "request" })), null, reasonCode);
  }
  // and the one skipped reason that keeps it on is still on
  assert.equal(hasWhatsappDraft(row({ status: "skipped", reasonCode: "NO_EMAIL", type: "loyalty_expiry", order: null })), true);
});

test("T26. with no order reference (null or empty) no draft shows a stray '#' in either language", () => {
  for (const type of WHATSAPP_TYPES) {
    for (const language of ["hi", "en"]) {
      for (const orderRef of [null, undefined, ""]) {
        const message = buildWhatsappMessage({ type, language, name: "Asha", orderRef });
        assert.doesNotMatch(message, /#/, `${type}/${language}/${JSON.stringify(orderRef)}`);
      }
    }
  }
});

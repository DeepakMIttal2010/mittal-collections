// S1b (checkout login extras, 2026-12-16): isCheckoutRedirect() decides
// whether /login and /register show the "log in to place your order"
// notice and the "Back to cart" link. It is only ever given the SANITIZED
// value that safeRedirect() returns -- never the raw ?redirect= parameter.
//   node --test scripts/checkout-redirect-notice.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import { safeRedirect, isCheckoutRedirect } from "../src/utils/safeRedirect.js";

test("isCheckoutRedirect: exactly /checkout, with or without a query string", () => {
  for (const p of ["/checkout", "/checkout?x=1", "/checkout?coupon=50%25", "/checkout?a=1&b=2"]) {
    assert.equal(isCheckoutRedirect(p), true, p);
  }
});

test("isCheckoutRedirect: look-alike and other paths are refused", () => {
  for (const p of [
    "/checkout-other",
    "/checkoutevil",
    "/checkouts",
    "/checkout/",
    "/checkout/x",
    "/checkout#x",
    "/cart",
    "/",
    "/my-orders",
    "/hi/checkout",
    "https://evil.com/checkout",
    "//evil.com/checkout",
    "checkout",
    "",
    null,
    undefined,
    123,
    {},
    ["/checkout"],
  ]) {
    assert.equal(isCheckoutRedirect(p), false, String(p));
  }
});

test("isCheckoutRedirect on safeRedirect() output: a checkout redirect is recognised", () => {
  for (const raw of ["/checkout", "/checkout?step=2", "/checkout?coupon=50%25", "/checkout#offer"]) {
    assert.equal(isCheckoutRedirect(safeRedirect(raw)), true, raw);
  }
});

test("isCheckoutRedirect on safeRedirect() output: hostile or other values never trigger it", () => {
  for (const raw of [
    "https://evil.com/checkout",
    "//evil.com/checkout",
    "/%2F%2Fevil.com/checkout",
    "javascript:alert(1)",
    "/checkout/",
    "/checkoutevil",
    "/my-orders",
    null,
    undefined,
    "",
  ]) {
    assert.equal(isCheckoutRedirect(safeRedirect(raw)), false, String(raw));
  }
});

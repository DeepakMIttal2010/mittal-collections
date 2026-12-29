// What the browser's Sentry setup removes from an error report (src/config/sentryOptions.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanUrl, redactText, scrubSentryBreadcrumb, scrubSentryEvent, sentryDataCollection } from "../src/config/sentryOptions.js";

const SITE = "https://www.mittalcollections.com";
const TOKEN = "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0";
const PRIVATE = /a1b2c3d4|ravi|9876543210|201010|ABCDE1234F/i;

test("addresses lose tokens, PIN codes, query strings and fragments", () => {
  for (const [input, expected] of [
    [`${SITE}/reset-password/${TOKEN}`, `${SITE}/reset-password/[removed]`],
    ["/reset-password/short", "/reset-password/[removed]"],
    [`${SITE}/newsletter/unsubscribe?email=ravi@example.com&token=${TOKEN}`, `${SITE}/newsletter/unsubscribe`],
    [`${SITE}/reminders/unsubscribe?t=${TOKEN}`, `${SITE}/reminders/unsubscribe`],
    [`${SITE}/login#access_token=${TOKEN}`, `${SITE}/login`],
    ["/api/delivery/check-pincode/201010", "/api/delivery/check-pincode/[removed]"],
    [`/x/${TOKEN}/y`, "/x/[removed]/y"],
    ["/x/ravi%40example.com", "/x/[email]"],
  ]) assert.equal(cleanUrl(input), expected);
});

test("ordinary addresses stay readable", () => {
  for (const url of [
    `${SITE}/product/507f1f77bcf86cd799439011/tulip-double-bedsheet-with-two-pillow-covers`,
    `${SITE}/my-orders/507f1f77bcf86cd799439011`,
    `${SITE}/assets/a-very-long-chunk-name-that-vite-could-make-Ckm8yzM_.js`,
    "/hi/accounting-services",
  ]) assert.equal(cleanUrl(url), url);
  assert.equal(cleanUrl(undefined), undefined);
});

test("error text keeps its meaning and loses personal data", () => {
  assert.equal(redactText("no reply for ravi@example.com, +91 98765-43210"), "no reply for [email], [number]");
  assert.equal(redactText(`Failed: ${SITE}/reset-password/${TOKEN}?x=1`), `Failed: ${SITE}/reset-password/[removed]`);
  assert.equal(redactText(`Unexpected token 'R', "Ravi" is not valid JSON`), "Unexpected token 'R', [removed] is not valid JSON");
  for (const text of [
    "Cannot read properties of undefined (reading 'price')",
    "Failed to fetch dynamically imported module: https://www.mittalcollections.com/assets/Cart-Ckm8yzM_.js",
    "Minified React error #31",
  ]) assert.equal(redactText(text), text);
});

test("an error event keeps what is needed to fix the bug", () => {
  const event = scrubSentryEvent({
    exception: { values: [{ type: "TypeError", value: "x is null for ravi@example.com", stacktrace: { frames: [
      { filename: `${SITE}/assets/index-Ckm8yzM_.js`, lineno: 1, colno: 99 },
      { filename: `${SITE}/reset-password/${TOKEN}`, lineno: 3 },
    ] } }] },
    transaction: `/reset-password/${TOKEN}`,
    user: { ip_address: "203.0.113.9" },
    extra: { componentStack: "\n at Cart\n at App", __serialized__: { name: "Ravi" } },
    request: { url: `${SITE}/reset-password/${TOKEN}?email=ravi@example.com`, headers: { "User-Agent": "test-browser", Referer: `${SITE}/x/ravi@example.com` }, cookies: { sid: "ravi" } },
  });
  assert.doesNotMatch(JSON.stringify(event), PRIVATE);
  const [{ type, value, stacktrace }] = event.exception.values;
  assert.deepEqual([type, value], ["TypeError", "x is null for [email]"]);
  assert.deepEqual(stacktrace.frames[0], { filename: `${SITE}/assets/index-Ckm8yzM_.js`, lineno: 1, colno: 99 });
  assert.deepEqual(event.extra, { componentStack: "\n at Cart\n at App" });
  assert.deepEqual(event.request, { url: `${SITE}/reset-password/[removed]`, headers: { "User-Agent": "test-browser" } });
  assert.equal(event.user, undefined);
});

test("breadcrumbs keep pages, clicks and calls, without personal data", () => {
  assert.equal(scrubSentryBreadcrumb({ category: "console", message: "x" }), null);
  const crumbs = [
    { category: "navigation", data: { from: `/reset-password/${TOKEN}`, to: "/login?email=ravi@example.com" } },
    { category: "fetch", data: { method: "POST", url: "/api/contact?m=9876543210", status_code: 500, request_body: "Ravi" } },
    { category: "ui.click", message: 'form > button#save.primary[aria-label="Edit Ravi"][type="button"]' },
  ].map(scrubSentryBreadcrumb);
  assert.doesNotMatch(JSON.stringify(crumbs), PRIVATE);
  assert.deepEqual(crumbs[0].data, { from: "/reset-password/[removed]", to: "/login" });
  assert.deepEqual(crumbs[1].data, { url: "/api/contact", method: "POST", status_code: 500 });
  assert.equal(crumbs[2].message, 'form > button#save.primary[type="button"]');
});

test("long input is handled quickly", () => {
  const started = performance.now();
  for (const part of ["a", "1-", '"', "a.", "@a", "/a", "/"]) redactText(part.repeat(200000));
  assert.ok(performance.now() - started < 1000);
});

test("instrument.js uses these options", () => {
  const src = readFileSync(new URL("../src/instrument.js", import.meta.url), "utf8");
  for (const line of ["dataCollection: sentryDataCollection", "beforeBreadcrumb: scrubSentryBreadcrumb", "beforeSend: scrubSentryEvent"]) assert.ok(src.includes(line), line);
  assert.equal(sentryDataCollection.userInfo, false);
  assert.deepEqual(sentryDataCollection.httpBodies, []);
});

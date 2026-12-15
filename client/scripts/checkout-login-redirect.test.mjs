// Checkout login PR-1 (design v2.2, approved 2026-12-14): safe redirect after login / signup.
//
// safeRedirect(raw, fallback = "/") decides where the customer goes after a successful login,
// OTP signup or Google signup:
//   - raw missing (null / undefined / "")  -> fallback ("/" normally, "/account" for a new Google account)
//   - raw valid (same origin + one of the 16 customer route patterns) -> that path, query kept, hash dropped
//   - raw invalid (other origin, unknown route, admin, malformed, too long) -> "/"
// Parsing uses the URL parser (not "does it start with /"), so encoded / backslash tricks cannot escape.
//
// Namespace import + destructuring: while the module or the function is missing,
// every test fails on its own (not one import error for the whole file).
import { test } from "node:test";
import assert from "node:assert/strict";

const mod = await import("../src/utils/safeRedirect.js").catch(() => ({}));
const fn = () => {
  const { safeRedirect } = mod;
  assert.equal(typeof safeRedirect, "function", "safeRedirect must be exported from src/utils/safeRedirect.js");
  return safeRedirect;
};

const ID = "6650a1b2c3d4e5f6a7b8c9d0";

// ---------- valid: all 16 customer patterns + "/" ----------
const VALID = [
  "/",
  "/checkout",
  "/account",
  "/change-password",
  "/edit-profile",
  "/loyalty-history",
  "/addresses",
  "/addresses/add",
  `/addresses/edit/${ID}`,
  "/my-orders",
  `/my-orders/${ID}`,
  `/my-orders/${ID}/receipt`,
  "/tickets",
  `/tickets/${ID}`,
  "/returns",
  "/notifications",
  `/product/${ID}`,
  `/product/${ID}/king-size-cotton-bedsheet`,
];

for (const path of VALID) {
  test(`CL-U valid: ${path} is kept`, () => {
    assert.equal(fn()(path), path);
  });
}

test("CL-U query is kept (Checkout's add-address link)", () => {
  assert.equal(fn()("/addresses/add?redirect=/checkout"), "/addresses/add?redirect=/checkout");
});

test("CL-U hash is dropped", () => {
  assert.equal(fn()("/my-orders#latest"), "/my-orders");
});

test("CL-U a long real product slug (about 100 characters) is still accepted", () => {
  const slug = "premium-king-size-cotton-bedsheet-with-two-pillow-covers-floral-print-blue-and-white-240-tc";
  const path = `/product/${ID}/${slug}`;
  assert.ok(path.length >= 100, "test value should be about 100 characters");
  assert.equal(fn()(path), path);
});

test("CL-U ids allow letters, digits, - and _", () => {
  assert.equal(fn()("/tickets/TK-2026_001"), "/tickets/TK-2026_001");
});

// ---------- missing vs invalid ----------
test("CL-U missing redirect -> default fallback /", () => {
  const f = fn();
  assert.equal(f(null), "/");
  assert.equal(f(undefined), "/");
  assert.equal(f(""), "/");
});

test("CL-U missing redirect -> the given fallback (/account for a new Google account)", () => {
  const f = fn();
  assert.equal(f(null, "/account"), "/account");
  assert.equal(f("", "/account"), "/account");
});

test("CL-U invalid redirect -> / even when a fallback is given", () => {
  assert.equal(fn()("https://evil.example", "/account"), "/");
});

// ---------- invalid: other origins and tricks ----------
const OTHER_ORIGIN = [
  "//evil.example",
  "//evil.example/checkout",
  "https://evil.example",
  "https://evil.example/checkout",
  "http://evil.example/checkout",
  "/\\evil.example",
  "\\\\evil.example",
  "/\\/evil.example",
  "javascript:alert(1)",
  "data:text/html,hi",
];
for (const raw of OTHER_ORIGIN) {
  test(`CL-U rejected (other origin / scheme): ${raw}`, () => {
    assert.equal(fn()(raw), "/");
  });
}

// ---------- invalid: same origin but not an allowed route ----------
const NOT_ALLOWED = [
  "/admin",
  "/admin/reports",
  "/admin/login",
  "/unknown",
  "/my-orders/../admin",
  "/reminders/unsubscribe?t=" + "a".repeat(48),
  "/login",
  "/register",
  "/checkout/extra",
  "/product",
  "%2F%2Fevil.example",
  "%2Fcheckout",
];
for (const raw of NOT_ALLOWED) {
  test(`CL-U rejected (not an allowed route): ${raw}`, () => {
    assert.equal(fn()(raw), "/");
  });
}

// ---------- invalid: malformed values ----------
test("CL-U id with a bad character is rejected", () => {
  assert.equal(fn()("/my-orders/<script>"), "/");
  assert.equal(fn()("/my-orders/abc.def"), "/");
});

test("CL-U id longer than 64 characters is rejected", () => {
  assert.equal(fn()(`/tickets/${"a".repeat(65)}`), "/");
  assert.equal(fn()(`/tickets/${"a".repeat(64)}`), `/tickets/${"a".repeat(64)}`);
});

test("CL-U value longer than 300 characters is rejected", () => {
  const long = `/addresses/add?x=${"a".repeat(300)}`;
  assert.ok(long.length > 300);
  assert.equal(fn()(long), "/");
});

test("CL-U non-string values are rejected", () => {
  const f = fn();
  assert.equal(f({ $gt: "" }), "/");
  assert.equal(f(42), "/");
  assert.equal(f(["/checkout"]), "/");
});

// ---------- Step 3 gap closure (owner-approved 2026-12-15) ----------
// S3: a value without a leading "/" is never resolved against the site root.
test("CL-U relative value without a leading / is rejected (S3)", () => {
  const f = fn();
  assert.equal(f("checkout"), "/");
  assert.equal(f("my-orders"), "/");
  assert.equal(f("checkout", "/account"), "/");
});

// S13: an allowlist miss goes to "/", never to the caller's fallback.
test("CL-U disallowed same-site path with a fallback still goes to / (S13)", () => {
  const f = fn();
  assert.equal(f("/admin", "/account"), "/");
  assert.equal(f("/admin/reports", "/account"), "/");
  assert.equal(f("/unknown", "/account"), "/");
});

// Defensive checks (owner-approved 2026-12-15): browsers drop tabs/newlines from URLs and turn
// "\" into "/", so values that only look valid after that clean-up are refused outright.
test("CL-U control characters are rejected", () => {
  const f = fn();
  assert.equal(f("/check\tout"), "/");
  assert.equal(f("/checkout\n"), "/");
  assert.equal(f("/my-orders\u0000"), "/");
  assert.equal(f("/my-orders\u007f"), "/");
});

test("CL-U backslashes are rejected anywhere", () => {
  const f = fn();
  assert.equal(f("/my-orders\\abc"), "/");
  assert.equal(f("/addresses/add?x=\\"), "/");
});

test("CL-U malformed % encoding is rejected", () => {
  const f = fn();
  assert.equal(f("/addresses/add?redirect=%E0%A4%A"), "/");
  assert.equal(f("/addresses/add?redirect=%"), "/");
  assert.equal(f("/addresses/add?redirect=%zz"), "/");
});

test("CL-U well-formed encoding is still accepted", () => {
  assert.equal(fn()("/addresses/add?redirect=%2Fcheckout"), "/addresses/add?redirect=%2Fcheckout");
});

// Round 31 #2: the unsubscribe links in our emails carry a personal token
// (/reminders/unsubscribe?t=...) and, for the newsletter, the subscriber's
// email address (/newsletter/unsubscribe?email=...&token=...). GA4's
// page_view and Meta Pixel's PageView send the full page URL, so those
// went to Google and Meta (Meta got the email address unredacted). The
// analytics loader in index.html must not run on these pages -- the same
// way it already skips /admin and local hosts. The password-reset page is
// private too: its address contains the reset key.
//
// Runs index.html's real inline loader script in a sandbox with a fake
// browser location, and checks whether gtag/fbq were set up.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const html = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.html"),
  "utf8",
);

// The inline loader: the body of the plain <script> block that sets up
// gtag. Plain string search, not an HTML-matching regex -- this only reads
// our own index.html.
const loader = (() => {
  const configAt = html.indexOf('gtag("config"');
  if (configAt === -1) return null;
  const open = "<script>";
  const start = html.lastIndexOf(open, configAt);
  const end = html.indexOf("</" + "script>", configAt);
  return start === -1 || end === -1 ? null : html.slice(start + open.length, end);
})();

const runLoader = (url, { goBackTo, appended = [] } = {}) => {
  const { hostname, pathname, search } = new URL(url);
  const listeners = [];
  let reloads = 0;
  const sandbox = {
    history: { pushState() {}, replaceState() {} },
    location: { hostname, pathname, search, href: url, reload: () => reloads++ },
    document: {
      createElement: (tagName) => ({ tagName }),
      head: { appendChild: (el) => appended.push(el) },
    },
    addEventListener: (type, fn) => listeners.push({ type, fn }),
  };
  sandbox.window = sandbox;
  // As in a browser: listeners run in the order they were added, until one stops the event.
  const fire = (type) => {
    let stopped = false;
    let ran = 0;
    for (const listener of listeners.filter((l) => l.type === type)) {
      if (stopped) break;
      ran++;
      listener.fn({ type, stopImmediatePropagation: () => (stopped = true) });
    }
    return ran;
  };
  const gaOff = () => sandbox["ga-disable-G-1HP8PP1ZDM"] === true;

  // The whole script runs first; the page finishes loading after that.
  vm.runInNewContext(loader, sandbox);
  fire("load");

  // Only then can the visitor press Back. GA, Meta and the app have added their own listeners by now.
  let back;
  if (goBackTo) {
    const before = { reloads, gaOff: gaOff() };
    let othersSaw = null;
    listeners.push({ type: "popstate", fn: () => (othersSaw = sandbox.location.pathname) });
    sandbox.location.pathname = goBackTo;
    const ran = fire("popstate");
    back = { ran, before, after: { reloads, gaOff: gaOff() }, othersSaw };
  }
  return {
    ga: Array.isArray(sandbox.dataLayer) && sandbox.dataLayer.length > 0,
    meta: typeof sandbox.fbq === "function",
    scripts: appended.filter((el) => el.src).map((el) => el.src),
    ...(back && { back }),
  };
};

const SITE = "https://www.mittalcollections.com";
const OFF = { ga: false, meta: false, scripts: [] };

test("the analytics loader script is found in index.html", () => {
  assert.ok(loader, "inline gtag/fbq loader script not found");
});

test("analytics still load on normal pages", () => {
  for (const p of ["/", "/hi", "/category/bedsheets", "/product/x", "/my-orders", "/unsubscribe-guide"]) {
    const r = runLoader(SITE + p);
    assert.equal(r.ga, true, `GA4 should load on ${p}`);
    assert.equal(r.meta, true, `Meta Pixel should load on ${p}`);
    assert.equal(r.scripts.length, 2, `both scripts on ${p}`);
  }
});

test("no GA4 or Meta Pixel on the reminder unsubscribe page", () => {
  const r = runLoader(`${SITE}/reminders/unsubscribe?t=${"a".repeat(48)}`);
  assert.deepEqual(r, { ga: false, meta: false, scripts: [] });
});

test("no GA4 or Meta Pixel on the newsletter unsubscribe page", () => {
  const r = runLoader(`${SITE}/newsletter/unsubscribe?email=a%40example.com&token=abc`);
  assert.deepEqual(r, { ga: false, meta: false, scripts: [] });
});

test("also blocked with a trailing slash or under the Hindi prefix", () => {
  for (const p of ["/reminders/unsubscribe/?t=x", "/newsletter/unsubscribe/?email=a", "/hi/reminders/unsubscribe?t=x", "/hi/newsletter/unsubscribe?token=x"]) {
    const r = runLoader(SITE + p);
    assert.deepEqual(r, { ga: false, meta: false, scripts: [] }, p);
  }
});

test("/admin and localhost stay blocked", () => {
  assert.deepEqual(runLoader(`${SITE}/admin/orders`), { ga: false, meta: false, scripts: [] });
  assert.deepEqual(runLoader("http://localhost:5173/"), { ga: false, meta: false, scripts: [] });
});

test("no GA4 or Meta Pixel on the password-reset page", () => {
  for (const p of ["/reset-password/abc123", "/reset-password/abc123/", "/Reset-Password/abc123", "/reset-password/abc123?x=1"]) {
    assert.deepEqual(runLoader(SITE + p), OFF, p);
  }
  assert.equal(runLoader(`${SITE}/forgot-password`).ga, true, "the page that asks for the email is not private");
});

test("going back to a private page reloads it before analytics can see the address", () => {
  for (const goBackTo of ["/reset-password/abc123", "/newsletter/unsubscribe"]) {
    const { back } = runLoader(`${SITE}/login`, { goBackTo });
    assert.deepEqual(back.before, { reloads: 0, gaOff: false }, "nothing happens until Back is pressed");
    assert.deepEqual(back.after, { reloads: 1, gaOff: true }, goBackTo);
    assert.equal(back.othersSaw, null, "listeners added later never see the address");
    assert.equal(back.ran, 1, "and no listener runs before ours");
  }
  const { back } = runLoader(`${SITE}/login`, { goBackTo: "/cart" });
  assert.deepEqual(back.after, { reloads: 0, gaOff: false }, "ordinary pages are not touched");
  assert.equal(back.othersSaw, "/cart", "analytics still sees ordinary pages");
});

test("the next page does not learn a private address from the referrer", () => {
  // What the script really adds to <head>, not what its source says.
  const referrerTags = (p) => {
    const appended = [];
    runLoader(SITE + p, { appended });
    return appended.filter((el) => el.name === "referrer").map(({ tagName, content }) => ({ tagName, content }));
  };
  for (const p of ["/reset-password/abc123", "/newsletter/unsubscribe?email=a", "/reminders/unsubscribe?t=x"]) {
    assert.deepEqual(referrerTags(p), [{ tagName: "meta", content: "origin" }], p);
  }
  for (const p of ["/", "/login", "/forgot-password", "/product/x", "/admin/orders"]) {
    assert.deepEqual(referrerTags(p), [], `${p} keeps the browser's normal referrer`);
  }
});

test("the shop visit log skips the password-reset page, and nothing in the app links to it", () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const tracker = fs.readFileSync(path.join(src, "components", "VisitTracker.jsx"), "utf8");
  const skip = tracker.indexOf("/^\\/reset-password\\//i.test(pathname)");
  assert.ok(skip !== -1 && skip < tracker.indexOf("recordVisit(pathname"), "skipped before the visit is recorded");

  const linking = fs.readdirSync(src, { recursive: true })
    .filter((file) => /\.jsx?$/.test(file))
    .filter((file) => /(?:to=|href=|navigate\()[^\n]*\/reset-password/.test(fs.readFileSync(path.join(src, file), "utf8")));
  assert.deepEqual(linking, [], "an in-app link would open the page with analytics already running");
});

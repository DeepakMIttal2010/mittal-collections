// IT Services pages must not be tracked by Google Analytics or Meta (owner decision 2026-12-29).
// They live in the same single-page app as the shop, so three things are checked:
//  1. a visit that starts on an IT page never sets the trackers up;
//  2. crossing between IT and the rest of the site always loads a new document, so trackers started
//     on a shop page cannot see an IT page, and the shop's trackers start again after leaving IT;
//  3. the IT pages' own visit log is still mounted.
// Runs index.html's real inline script in a sandbox with a fake browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import { IT_OTHER_SERVICES } from "../src/config/itServices.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const html = read("index.html");
const loader = (() => {
  const at = html.indexOf('gtag("config"');
  const start = html.lastIndexOf("<script>", at);
  return html.slice(start + "<script>".length, html.indexOf("</" + "script>", at));
})();

const SITE = "https://www.mittalcollections.com";
const GA_OFF = "ga-disable-G-1HP8PP1ZDM";
const IT_PAGES = ["/it-services", "/hi/it-services", "/policies/it-services-privacy-policy"];
const OTHER_PAGES = [
  "/", "/hi", "/category/bedsheets", "/business", "/policies/privacy-policy",
  "/it-services-guide", "/articles/it-services", "/cs-geetika-mittal",
];

const open = (path, origin = SITE) => {
  const calls = { assign: [], replace: [], reload: 0, push: [], replaceState: [] };
  const appended = [];
  const listeners = [];
  const url = new URL(path, origin);
  const sandbox = {
    URL,
    location: {
      hostname: url.hostname, origin: url.origin, pathname: url.pathname, search: url.search, href: url.href,
      reload: () => calls.reload++,
      assign: (to) => calls.assign.push(String(to)),
      replace: (to) => calls.replace.push(String(to)),
    },
    history: {
      pushState: (_s, _t, to) => calls.push.push(to),
      replaceState: (_s, _t, to) => calls.replaceState.push(to),
    },
    document: { createElement: (tagName) => ({ tagName }), head: { appendChild: (el) => appended.push(el) } },
    addEventListener: (type, fn) => listeners.push({ type, fn }),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(loader, sandbox);
  const fire = (type) => {
    let stopped = false;
    for (const l of listeners.filter((x) => x.type === type)) {
      if (stopped) break;
      l.fn({ type, stopImmediatePropagation: () => (stopped = true) });
    }
  };
  fire("load");
  return {
    calls, sandbox,
    tracked: Array.isArray(sandbox.dataLayer) || typeof sandbox.fbq === "function" || appended.some((el) => el.src),
    referrer: appended.find((el) => el.name === "referrer")?.content,
    back: (to) => {
      let othersSaw = null;
      listeners.push({ type: "popstate", fn: () => (othersSaw = sandbox.location.pathname) });
      sandbox.location.pathname = to;
      fire("popstate");
      return { reloads: calls.reload, gaOff: sandbox[GA_OFF] === true, othersSaw };
    },
  };
};

test("no GA4 or Meta Pixel when a visit starts on an IT page, in any spelling the router accepts", () => {
  const spellings = ["/it-services/", "/IT-Services", "/it%2Dservices", "/it-services?utm_source=whatsapp", "/hi/it-services/", "/Policies/IT-Services-Privacy-Policy/"];
  for (const p of [...IT_PAGES, ...spellings]) assert.equal(open(p).tracked, false, p);
});

test("other pages are still tracked, including ones with a similar address", () => {
  for (const p of OTHER_PAGES) assert.equal(open(p).tracked, true, p);
});

test("the owner's tracker table: shop both, Accounting GA4 only, IT none", () => {
  const running = (p) => {
    const { sandbox } = open(p);
    return [Array.isArray(sandbox.dataLayer), typeof sandbox.fbq === "function"];
  };
  for (const p of OTHER_PAGES) assert.deepEqual(running(p), [true, true], p);
  for (const p of ["/accounting-services", "/hi/accounting-services", "/accounting-services/privacy-policy"]) assert.deepEqual(running(p), [true, false], p);
  for (const p of IT_PAGES) assert.deepEqual(running(p), [false, false], p);
});

// The customer feedback form promises no Google Analytics or Meta (owner decision 2026-12-30).
const FEEDBACK_PAGES = ["/review", "/hi/review", "/policies/review-privacy-notice"];

test("the feedback form and its notice run no tracker, when opened directly or reached from the shop", () => {
  for (const p of [...FEEDBACK_PAGES, "/review/", "/Review", "/review?x=1"]) {
    assert.equal(open(p).tracked, false, p);
    assert.equal(open(p).referrer, "origin", p);
    const shop = open("/");
    shop.sandbox.history.pushState({}, "", p);
    assert.deepEqual([shop.calls.assign, shop.calls.push, shop.sandbox[GA_OFF]], [[SITE + p], [], true], p);
    const leaving = open(p);
    leaving.sandbox.history.pushState({}, "", "/cart");
    assert.deepEqual(leaving.calls.assign, [`${SITE}/cart`], p);
  }
  for (const p of FEEDBACK_PAGES) assert.deepEqual(open("/").back(p), { reloads: 1, gaOff: true, othersSaw: null }, p);
  for (const p of ["/reviews", "/review/x", "/product/1/review"]) assert.equal(open(p).tracked, true, p);
});

test("between Accounting and IT, both ways, a new page is loaded and GA4 never sees the IT address", () => {
  const toIt = open("/accounting-services");
  toIt.sandbox.history.pushState({}, "", "/it-services");
  assert.deepEqual([toIt.calls.assign, toIt.sandbox[GA_OFF]], [[`${SITE}/it-services`], true]);
  const back = open("/it-services");
  back.sandbox.history.pushState({}, "", "/accounting-services");
  assert.deepEqual(back.calls.assign, [`${SITE}/accounting-services`]);
  assert.deepEqual(open("/accounting-services").back("/it-services"), { reloads: 1, gaOff: true, othersSaw: null });
  assert.deepEqual(open("/").back("/accounting-services"), { reloads: 1, gaOff: false, othersSaw: null });
});

test("in-app navigation from a tracked page to an IT page becomes a full page load", () => {
  for (const to of IT_PAGES) {
    const push = open("/");
    push.sandbox.history.pushState({}, "", `${to}?utm_source=x#enquiry`);
    assert.deepEqual(push.calls.assign, [`${SITE}${to}?utm_source=x#enquiry`]);
    assert.deepEqual(push.calls.push, [], "the address never changes inside the tracked page");

    const replace = open("/");
    replace.sandbox.history.replaceState({}, "", to);
    assert.deepEqual(replace.calls.replace, [SITE + to]);
    assert.deepEqual(replace.calls.replaceState, []);
  }
});

test("in-app navigation from an IT page to the rest of the site becomes a full page load, so the shop is tracked again", () => {
  for (const from of IT_PAGES) {
    const page = open(from);
    page.sandbox.history.pushState({}, "", "/category/bedsheets");
    assert.deepEqual(page.calls.assign, [`${SITE}/category/bedsheets`], from);
  }
});

test("navigation that does not cross the line is left alone", () => {
  const it = open("/it-services");
  it.sandbox.history.pushState({}, "", "/policies/it-services-privacy-policy");
  it.sandbox.history.replaceState({}, "", "/hi/it-services");
  it.sandbox.history.replaceState({}, "");
  assert.deepEqual([it.calls.assign, it.calls.replace], [[], []]);
  assert.deepEqual(it.calls.push, ["/policies/it-services-privacy-policy"]);
  assert.equal(it.calls.replaceState.length, 2);

  const shop = open("/");
  shop.sandbox.history.pushState({}, "", "/cart");
  assert.deepEqual([shop.calls.push, shop.calls.assign], [["/cart"], []]);
});

test("Back / Forward across the line reloads before any tracker sees the address", () => {
  for (const to of IT_PAGES) assert.deepEqual(open("/").back(to), { reloads: 1, gaOff: true, othersSaw: null }, to);
  for (const from of IT_PAGES) assert.equal(open(from).back("/cart").reloads, 1, from);
  assert.deepEqual(open("/").back("/cart"), { reloads: 0, gaOff: false, othersSaw: "/cart" });
  assert.equal(open("/it-services").back("/hi/it-services").reloads, 0);
});

test("the shop page opened next is not told which IT page the visitor came from", () => {
  for (const p of IT_PAGES) assert.equal(open(p).referrer, "origin", p);
  assert.equal(open("/").referrer, undefined);
});

test("the admin panel and localhost keep their normal navigation", () => {
  for (const page of [open("/admin/orders"), open("/", "http://localhost:5173")]) {
    page.sandbox.history.pushState({}, "", "/it-services");
    assert.deepEqual([page.calls.push, page.calls.assign], [["/it-services"], []]);
    assert.equal(page.tracked, false);
  }
});

test("links between IT and the rest of the site are written as full page loads", () => {
  assert.match(read("src/components/Footer/Footer.jsx"), /to=\{isHindi \? "\/hi\/it-services" : "\/it-services"\}\s+reloadDocument\s/);
  assert.match(read("src/it-services/ITLayout.jsx"), /<Link to=\{isHindi \? "\/hi" : "\/"\} reloadDocument /);
  assert.match(read("src/pages/ITServices.jsx"), /<Link to=\{isHindi \? o\.path\[1\] : o\.path\[0\]\} reloadDocument=\{o\.key === "cs" \|\| o\.key === "accounting"\} className/);
  assert.deepEqual(IT_OTHER_SERVICES.filter((o) => !o.url && !o.path[0].endsWith("/it-services")).map((o) => o.key).sort(), ["accounting", "cs"], "a new card needs a full page load too");
});

test("the IT pages keep their own visit log and call no tracker themselves", () => {
  assert.match(read("src/it-services/ITLayout.jsx"), /<ItVisitTracker \/>/);
  for (const f of ["src/it-services/ITLayout.jsx", "src/it-services/ItVisitTracker.jsx", "src/pages/ITServices.jsx"]) {
    assert.doesNotMatch(read(f), /gtag|fbq|utils\/analytics/, f);
  }
});

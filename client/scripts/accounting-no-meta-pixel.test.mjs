// The Accounting Services pages must not run the Meta Pixel (owner decision 2026-12-29, until the legal
// review of their privacy text). GA4 stays on them, and the shop and IT Services keep both.
//
// Meta's script reports every in-app page change by itself, so leaving the Pixel out of a direct visit is not
// enough: moving between these pages and the rest of the site has to load a new document.
//   node --test scripts/accounting-no-meta-pixel.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import { buildCsShell } from "./build-cs-html.mjs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const INDEX = read("index.html");
const GA_SRC = "https://www.googletagmanager.com/gtag/js?id=G-1HP8PP1ZDM";
const META_SRC = "https://connect.facebook.net/en_US/fbevents.js";

const ACCOUNTING = [
  "/accounting-services",
  "/accounting-services/",
  "/accounting-services/privacy-policy",
  "/hi/accounting-services",
  "/hi/accounting-services/",
  "/Accounting-Services", // the router accepts any letter case
];
const OTHERS = ["/", "/hi", "/it-services", "/hi/it-services", "/business", "/category/bedsheets", "/policies/privacy-policy", "/accounting-services-guide"];

// Runs the page's real inline script the way a browser does: script first, then "load", then maybe one
// navigation: "back" (Back or Forward), "pushState" or "replaceState" (what the router calls for any in-app link).
const visit = (html, pathname, goTo, how = "back") => {
  const at = html.indexOf('gtag("config"');
  const script = html.slice(html.lastIndexOf("<script>", at) + "<script>".length, html.indexOf("</" + "script>", at));
  const scripts = [];
  const listeners = [];
  let reloads = 0;
  const loaded = []; // new documents asked for, without the address having changed yet
  const location = {
    hostname: "www.mittalcollections.com",
    pathname,
    get href() { return `https://${this.hostname}${this.pathname}`; },
    reload: () => reloads++,
    assign: (url) => loaded.push(["assign", url]),
    replace: (url) => loaded.push(["replace", url]),
  };
  const changeAddress = (state, title, url) => {
    if (url != null) location.pathname = new URL(url, location.href).pathname;
  };
  const sandbox = {
    location,
    URL,
    history: { pushState: changeAddress, replaceState: changeAddress },
    document: { createElement: () => ({}), head: { appendChild: (el) => el.src && scripts.push(el.src) } },
    addEventListener: (type, fn) => listeners.push({ type, fn }),
  };
  sandbox.window = sandbox;
  const fire = (type) => {
    let stopped = false;
    for (const l of listeners.filter((x) => x.type === type)) {
      if (!stopped) l.fn({ type, stopImmediatePropagation: () => (stopped = true) });
    }
  };
  vm.runInNewContext(script, sandbox);
  fire("load");
  let trackersSaw = null;
  if (goTo && how !== "back") {
    // As Meta's fbevents.js does once loaded: wrap the function, call it, then report if the address changed.
    const wrapped = sandbox.history[how];
    sandbox.history[how] = function (...args) {
      const before = location.href;
      wrapped.apply(this, args);
      if (location.href !== before) trackersSaw = location.pathname;
    };
    sandbox.history[how]({}, "", goTo);
  } else if (goTo) {
    // GA4, Meta and the app add their own listeners after ours.
    listeners.push({ type: "popstate", fn: () => (trackersSaw = sandbox.location.pathname) });
    sandbox.location.pathname = goTo;
    fire("popstate");
  }
  return { ga: Array.from(sandbox.dataLayer || [], (a) => a[0]), meta: Array.from(sandbox.fbq?.queue || [], (a) => a[1]), scripts, reloads, loaded, trackersSaw };
};

test("no Meta Pixel on any Accounting page; GA4 still runs there", () => {
  for (const p of ACCOUNTING) {
    const r = visit(INDEX, p);
    assert.deepEqual([r.ga, r.meta, r.scripts], [["js", "config"], [], [GA_SRC]], p);
  }
});

test("the shop and IT Services keep the Meta Pixel and GA4", () => {
  for (const p of OTHERS) {
    const r = visit(INDEX, p);
    assert.deepEqual([r.ga, r.meta, r.scripts], [["js", "config"], ["1309398947938801", "PageView"], [GA_SRC, META_SRC]], p);
  }
});

test("Back or Forward across the boundary loads the page again before any tracker sees it", () => {
  for (const [from, to] of [["/", "/accounting-services"], ["/it-services", "/hi/accounting-services"], ["/accounting-services", "/"], ["/accounting-services/privacy-policy", "/hi"]]) {
    const r = visit(INDEX, from, to);
    assert.deepEqual([r.reloads, r.trackersSaw], [1, null], `${from} to ${to}`);
  }
  for (const [from, to] of [["/", "/cart"], ["/accounting-services", "/accounting-services/privacy-policy"], ["/accounting-services", "/hi/accounting-services"]]) {
    const r = visit(INDEX, from, to);
    assert.deepEqual([r.reloads, r.trackersSaw], [0, to], `${from} to ${to}`);
  }
});

test("the CS Geetika Mittal page still has GA4 and no Meta Pixel", () => {
  const r = visit(buildCsShell(INDEX), "/cs-geetika-mittal");
  assert.deepEqual([r.ga, r.meta, r.scripts], [["js", "config"], [], [GA_SRC]]);
});

test("every link between the Accounting pages and the rest of the site loads a new document", () => {
  // The whole opening tag of each <Link> whose target matches.
  const links = (file, target) => read(file).split("<Link").slice(1).map((s) => s.split(/>\s*\r?\n|>\{|\sclassName=/)[0]).filter((s) => target.test(s));
  for (const file of ["src/components/Footer/Footer.jsx", "src/pages/business/BusinessHome.jsx"]) {
    const found = links(file, /accounting-services/);
    assert.equal(found.length, 1, file);
    assert.match(found[0], /\sreloadDocument\s/, file);
  }
  assert.match(read("src/pages/ITServices.jsx"), /reloadDocument=\{[^}]*o\.key === "accounting"\}/);

  const out = links("src/accounting-services/AccountingLayout.jsx", /"\/hi" : "\/"/);
  assert.equal(out.length, 1, "the link back to the shop");
  assert.match(out[0], /\sreloadDocument/);

  // A new page that links here must be added above.
  const src = fs.readdirSync(new URL("../src", import.meta.url), { recursive: true }).map((f) => f.replaceAll("\\", "/"));
  const linking = src.filter((f) => /\.jsx$/.test(f) && !f.startsWith("accounting-services/") && /to=[^\n]*accounting-services/.test(read(`src/${f}`)));
  assert.deepEqual(linking.sort(), ["components/Footer/Footer.jsx", "pages/business/BusinessHome.jsx"]);
});

test("an unknown in-app link to or from Accounting loads a new document; no tracker sees the address", () => {
  const SITE = "https://www.mittalcollections.com";
  const crossings = [
    ...ACCOUNTING.map((p) => ["/", p]),
    ["/it-services", "/accounting-services#enquiry"],
    ["/login", "/hi/accounting-services?x=1"],
    ["/accounting-services", "/"],
    ["/hi/accounting-services", "/category/bedsheets"],
  ];
  for (const [from, to] of crossings) {
    for (const [how, load] of [["pushState", "assign"], ["replaceState", "replace"]]) {
      const r = visit(INDEX, from, to, how);
      assert.deepEqual([Array.from(r.loaded), r.trackersSaw], [[[load, SITE + to]], null], `${how} ${from} to ${to}`);
    }
  }
});

test("other in-app links work as before and are still tracked", () => {
  for (const [from, to] of [["/", "/cart"], ["/it-services", "/hi/it-services"], ["/accounting-services", "/accounting-services/privacy-policy"], ["/accounting-services", "/hi/accounting-services"]]) {
    for (const how of ["pushState", "replaceState"]) {
      const r = visit(INDEX, from, to, how);
      assert.deepEqual([r.loaded, r.trackersSaw], [[], to], `${how} ${from} to ${to}`);
    }
  }
  const same = visit(INDEX, "/accounting-services", undefined);
  assert.deepEqual([same.loaded, same.reloads], [[], 0], "opening a page never loads it twice");
});

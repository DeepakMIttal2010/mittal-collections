// Bulk Orders page (/bulk-orders, /hi/bulk-orders): crawler HTML, sitemap, rewrites, message and copy limits.
//   node --test scripts/bulk-orders.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as cfg from "../src/config/bulkOrders.js";

process.env.VITE_API_URL = "https://api.test";
const { default: render } = await import("../api/render.js");
const { default: sitemap } = await import("../api/sitemap.js");
const SHELL = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const SITE = "https://www.mittalcollections.com";
let settings; // what /api/settings answers; null = the API is down
globalThis.fetch = async (url) => {
  if (String(url) === "https://api.test/api/settings") {
    if (!settings) throw new Error("API down");
    return { ok: true, status: 200, json: async () => ({ success: true, settings }) };
  }
  if (String(url) === `${SITE}/index.html`) return { ok: true, status: 200, text: async () => SHELL };
  throw new Error(`unexpected fetch ${url}`);
};
const call = async (handler, path) => {
  const out = { status: 200, body: "" };
  const res = { setHeader() {}, status(c) { out.status = c; return res; }, send(b) { out.body = String(b); }, end(b) { if (b) out.body = String(b); }, redirect(c, u) { out.status = c; out.body = u; } };
  await handler({ query: { path }, headers: { "user-agent": "Googlebot/2.1", host: "www.mittalcollections.com" } }, res);
  return out;
};
const esc = (s) => s.replace(/&/g, "&amp;");
const allText = JSON.stringify([
  cfg.BULK_TITLE, cfg.BULK_DESCRIPTION, cfg.BULK_INTRO, cfg.BULK_STEPS, cfg.BULK_NOTE,
  cfg.BULK_CATEGORIES.map((c) => [c.title, c.text, c.button, c.browse]),
]);

for (const [path, lang, i] of [["/bulk-orders", "en", 0], ["/hi/bulk-orders", "hi", 1]]) {
  test(`crawler HTML for ${path}: whole page, one h1, own canonical, language pair`, async () => {
    settings = { phone: "98765 43210" };
    const { status, body } = await call(render, path);
    assert.equal(status, 200);
    assert.match(body, new RegExp(`<html[^>]*lang="${lang}"`));
    assert.equal((body.match(/<h1>/g) || []).length, 1);
    assert.equal((body.match(/rel="canonical"/g) || []).length, 1);
    assert.ok(body.includes(`rel="canonical" href="${SITE}${path}"`));
    for (const l of ["en", "hi", "x-default"]) assert.match(body, new RegExp(`hreflang="${l}"`));
    for (const x of [cfg.BULK_TITLE, cfg.BULK_INTRO, cfg.BULK_NOTE, ...cfg.BULK_STEPS, ...cfg.BULK_CATEGORIES.flatMap((c) => [c.title, c.text])]) {
      assert.ok(body.includes(esc(x[i])), x[i]);
    }
    // Each card links to its own products, and to nothing else.
    const cards = [...body.matchAll(/<li><h2>([^<]*)<\/h2>(.*?)<\/li>/gs)].map((m) => [m[1], [...m[2].matchAll(/href="([^"]*\/category\/[^"]*)"/g)].map((a) => a[1])]);
    const slugs = [["blankets"], ["bedsheets/book-fold-packaging"], ["comforters"], ["towels", "curtains", "cushion-covers"]];
    assert.deepEqual(cards, cfg.BULK_CATEGORIES.map((c, n) => [esc(c.title[i]), slugs[n].map((s) => `${SITE}${i ? "/hi" : ""}/category/${s}`)]));
    assert.equal(body.match(/<title>([^<]*)<\/title>/)[1], esc(`${cfg.BULK_TITLE[i]} | Mittal Collections`));
    const descriptions = [...body.matchAll(/<meta name="description" content="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(descriptions, [esc(cfg.BULK_DESCRIPTION[i])]);
    // The four enquiry links a customer sees: same label, number and message.
    const links = [...body.matchAll(/<a href="(https:\/\/wa\.me\/[^"]*)">([^<]*)<\/a>/g)].map((m) => [m[1].replace(/&#39;/g, "'").replace(/&amp;/g, "&"), m[2]]);
    assert.deepEqual(links, cfg.BULK_CATEGORIES.map((c) => [cfg.buildBulkOrderUrl("98765 43210", c), c.button[i]]));
  });

  test(`crawler HTML for ${path} without a shop number or with the API down: contact links, page still complete`, async () => {
    for (settings of [{ phone: "" }, null]) {
      const { status, body } = await call(render, path);
      assert.equal(status, 200);
      assert.doesNotMatch(body, /href="https:\/\/wa\.me/);
      assert.equal(body.split(`<a href="${SITE}/contact">${cfg.BULK_CONTACT[i]}</a>`).length - 1, cfg.BULK_CATEGORIES.length);
      assert.ok(body.includes(esc(cfg.BULK_NOTE[i])));
    }
  });
}

test("sitemap lists both URLs with the language pair", async () => {
  const { body } = await call(sitemap);
  for (const path of ["/bulk-orders", "/hi/bulk-orders"]) {
    const entry = body.split("<url>").find((x) => x.includes(`<loc>${SITE}${path}</loc>`));
    assert.ok(entry, path);
    for (const [l, href] of [["en", "/bulk-orders"], ["hi", "/hi/bulk-orders"], ["x-default", "/bulk-orders"]]) {
      assert.ok(entry.includes(`hreflang="${l}" href="${SITE}${href}"`), `${path} ${l}`);
    }
  }
});

test("vercel.json sends crawlers for both URLs to render.js, with the same rule as New Arrivals", () => {
  const { rewrites } = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const rule = (source) => rewrites.filter((r) => r.source === source);
  for (const p of ["", "/hi"]) {
    const [mine, extra] = rule(`${p}/bulk-orders`);
    assert.equal(extra, undefined);
    assert.equal(mine.destination, `/api/render?path=${p}/bulk-orders`);
    assert.deepEqual(mine.has, rule(`${p}/new-arrivals`)[0].has);
  }
});

test("WhatsApp message: category, quantity, city/PIN, purpose, optional name; null without a number", () => {
  for (const category of cfg.BULK_CATEGORIES) {
    const url = new URL(cfg.buildBulkOrderUrl("98765 43210", category));
    assert.equal(url.origin + url.pathname, "https://wa.me/919876543210");
    const text = url.searchParams.get("text");
    for (const x of [`Category: *${category.message}*`, "Quantity (lagbhag):", "City / PIN code:", "Purpose (Donation / Gifting / Business / Other):", "Naam (optional):"]) {
      assert.ok(text.includes(x), x);
    }
  }
  for (const phone of ["", null, undefined]) assert.equal(cfg.buildBulkOrderUrl(phone, cfg.BULK_CATEGORIES[0]), null);
});

test("the note asks customers to confirm; it does not suggest assorted colours or designs", () => {
  assert.doesNotMatch(allText, /may vary|assorted|अलग-अलग/i);
  for (const x of ["colours", "designs", "rate", "quantity", "delivery"]) assert.ok(cfg.BULK_NOTE[0].includes(x), x);
});

test("copy promises no price, minimum quantity, stock, GST bill, discount or delivery area", () => {
  assert.doesNotMatch(allText, /₹|\bRs\b|GST|invoice|minimum|in stock|discount|cheapest|lowest|wholesale|free delivery|across India|पूरे भारत|छूट|सबसे सस्त|न्यूनतम|स्टॉक|बिल/i);
  for (const pair of [cfg.BULK_TITLE, cfg.BULK_DESCRIPTION, cfg.BULK_INTRO, cfg.BULK_NOTE, ...cfg.BULK_STEPS]) {
    assert.equal(pair.length, 2);
    assert.match(pair[1], /[\u0900-\u097F]/);
  }
});

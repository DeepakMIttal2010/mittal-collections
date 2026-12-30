// The data render.js embeds for a visitor's category page
// (window.__PRELOADED_CATEGORY__) must hold only what CategoryPage.jsx
// reads: this category and its own subcategories, not the whole shop's
// (that was ~200 KB in front of the page content on every category page).
// Runs the real handler against a mocked API.
//   node --test scripts/render-category-preload.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const API = "https://api.test";
process.env.VITE_API_URL = API;
const { default: handler } = await import("../api/render.js");

const SITE = "https://www.mittalcollections.com";
const SHELL = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const cat = (id, name, nameHi, slug) => ({ _id: id, name, nameHi, slug, isActive: true, aboutText: `About ${name}` });
const CATEGORIES = [cat("c1", "Curtains", "पर्दे", "curtains"), cat("c2", "Doormats", "डोरमैट", "doormats")];
const sub = (id, c, name, nameHi, slug, groupLabel, displayOrder) => ({
  _id: id, name, nameHi, slug, groupLabel, displayOrder, isActive: true, productCount: 1,
  aboutText: `About ${name}`, subtitle: `Sub ${name}`,
  category: { _id: c._id, name: c.name, nameHi: c.nameHi, slug: c.slug },
});
const SUBCATEGORIES = [
  sub("s2", CATEGORIES[0], "Satin", "साटन", "satin", "By Material", 2),
  sub("s9", CATEGORIES[1], "Anti Slip", "एंटी स्लिप", "anti-slip", "Feature", 1),
  sub("s1", CATEGORIES[0], "7x4 Ft", "7x4 फ़ीट", "7x4-ft", "Size", 1),
  { ...sub("s0", CATEGORIES[0], "Orphan", "ऑर्फ़न", "orphan", "Size", 3), category: null },
];
const PRODUCTS = [{ _id: "p1", name: "Curtain", nameHi: "पर्दा", slug: "curtain", price: 100, stock: 1, images: [], subcategories: ["s1", "s2"] }];

globalThis.fetch = async (url) => {
  url = String(url);
  const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  if (url === `${SITE}/index.html`) return { ok: true, status: 200, text: async () => SHELL };
  if (url === `${API}/api/categories`) return json({ success: true, categories: CATEGORIES });
  if (url === `${API}/api/subcategories`) return json({ success: true, subcategories: SUBCATEGORIES });
  if (url.startsWith(`${API}/api/products?`)) return json({ success: true, products: PRODUCTS });
  if (url.startsWith(`${API}/api/settings`)) return json({ success: true, settings: {} });
  throw new Error(`unexpected fetch ${url}`);
};

const VISITOR = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36";
const BOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
async function render(path, ua = VISITOR) {
  let body = "";
  const res = { setHeader() {}, status() { return res; }, send(b) { body = String(b); }, redirect() {} };
  await handler({ query: { path }, headers: { host: "www.mittalcollections.com", "user-agent": ua } }, res);
  return body;
}
const preload = (html) => JSON.parse(html.match(/window\.__PRELOADED_CATEGORY__ = (.*?);<\/script>/)[1]);
// Exactly what CategoryPage.jsx derives from the two lists.
const derive = (categories, subcategories, slug) => {
  const category = categories.find((c) => c.slug === slug);
  return { category, subs: subcategories.filter((s) => s.category?._id === category._id).sort((a, b) => a.displayOrder - b.displayOrder) };
};

for (const path of ["/category/curtains", "/category/curtains/satin", "/hi/category/curtains", "/hi/category/curtains/satin", "/category/doormats"]) {
  const slug = path.split("/category/")[1].split("/")[0];
  test(`${path}: only this category's data is embedded, and the page derives the same result`, async () => {
    const data = preload(await render(path));
    assert.deepEqual(data.categories.map((c) => c.slug), [slug]);
    assert.ok(data.subcategories.every((s) => s.category?.slug === slug), "no other category's subcategories");
    assert.deepEqual(derive(data.categories, data.subcategories, slug), derive(CATEGORIES, SUBCATEGORIES, slug));
    assert.equal(data.categorySlug, slug);
    assert.equal(data.subcategorySlug, path.split("/category/")[1].split("/")[1] ?? null);
    assert.deepEqual(data.products, PRODUCTS);
  });
}

test("bots get no embedded data, as before", async () => {
  assert.ok(!(await render("/category/curtains/satin", BOT)).includes("__PRELOADED_CATEGORY__"));
});

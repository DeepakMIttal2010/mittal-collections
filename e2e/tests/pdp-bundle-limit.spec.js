import { test, expect } from "@playwright/test";

// PDP audit 2026-12-02 follow-up: "Complete the Look" fetched the WHOLE
// partner category (Bedsheets: 64 cards, 484 KB raw) and the page then kept
// only the first 8. It now asks for limit=8: the same first 8 cards in the
// same order (the server slices after the same sort), far less data.
//
// Works against the vite dev server (CI) and a production build: it checks
// every request's query string, not how many times a request was made.
// All API calls are mocked; every non-GET is aborted.

test.setTimeout(120_000);

const mkCat = (n, name, slug) => ({ _id: `c${n}`, name, nameHi: name, slug, isActive: true, image: "" });
const CATS = {
  1: mkCat(1, "Bedsheets", "bedsheets"),
  2: mkCat(2, "Cushion Covers", "cushion-covers"),
  3: mkCat(3, "Doormats", "doormats"),
  4: mkCat(4, "Cushions", "cushions"),
};
// The four live rules, in the live order. The page takes the FIRST active
// rule that contains the product's category.
const RULES = [
  [1, 2],
  [1, 3],
  [2, 3],
  [4, 2],
].map(([a, b]) => ({ isActive: true, categoryA: CATS[a], categoryB: CATS[b], discountPercent: 5 }));

const card = (id, name, cat, n) => ({
  _id: id,
  name,
  slug: name.toLowerCase().replace(/\s+/g, "-"),
  price: 500 + n,
  oldPrice: 0,
  stock: 5,
  isActive: true,
  image: "",
  images: [],
  rating: 5,
  category: cat,
  subcategories: [],
  variants: [],
  averageRating: 0,
  totalReviews: 0,
  createdAt: new Date(Date.now() - n * 86400000).toISOString(),
});
// 12 products per category, newest first, like the listing API returns them.
const ITEMS = Object.fromEntries(
  Object.values(CATS).map((c) => [c._id, Array.from({ length: 12 }, (_, i) => card(`${c._id}-${i + 1}`, `${c.name} Item ${i + 1}`, c, i + 1))]),
);
const MAIN = Object.fromEntries(Object.values(CATS).map((c, i) => [`main${c._id.slice(1)}`, card(`main${c._id.slice(1)}`, `Main ${c.name}`, c, 20 + i)]));

async function setup(page) {
  // Query strings of every GET /api/products?... that names a category.
  const listCalls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    const p = url.pathname;
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (p === "/api/categories") return json({ categories: Object.values(CATS) });
    if (p === "/api/subcategories") return json({ subcategories: [] });
    if (p === "/api/settings") {
      return json({ settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [], bundleRules: RULES } });
    }
    if (p === "/api/rewards/public") {
      return json({ loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 0.1, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } });
    }
    if (p === "/api/products") {
      const category = url.searchParams.get("category");
      if (category) listCalls.push(url.searchParams);
      let products = ITEMS[category] || [];
      const limit = parseInt(url.searchParams.get("limit"), 10);
      if (limit > 0) products = products.slice(0, limit);
      return json({ products });
    }
    const rel = p.match(/^\/api\/products\/(main\d)\/related$/);
    if (rel) return json({ products: [] });
    const one = p.match(/^\/api\/products\/(main\d)$/);
    if (one) return json({ product: MAIN[one[1]] });
    return json({ products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [], totalReviews: 0, averageRating: 0 });
  });
  await page.addInitScript(() => {
    localStorage.setItem("language", "en");
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.gtag = () => {};
  });
  return listCalls;
}

// [page's own category, its id number, partner the FIRST matching rule gives, partner id number]
const CASES = [
  ["Bedsheets", 1, "Cushion Covers", 2],
  ["Cushions", 4, "Cushion Covers", 2],
  ["Cushion Covers", 2, "Bedsheets", 1],
  ["Doormats", 3, "Bedsheets", 1],
];

for (const [own, ownN, partner, partnerN] of CASES) {
  test(`PB-E1 ${own} product page: the partner (${partner}) is fetched with limit=8 and shows the same first 8 cards in order`, async ({ page }) => {
    const calls = await setup(page);
    await page.goto(`/product/main${ownN}/main-${own.toLowerCase().replace(/\s+/g, "-")}`);
    const section = page.locator("div.mt-16", { has: page.getByText("Complete the Look") });
    await expect(section).toBeVisible({ timeout: 60_000 });
    await expect(section.getByText(`Add a ${partner} to this order`)).toBeVisible();
    // Every listing request that names a category is for the partner, with limit=8.
    expect(calls.length).toBeGreaterThan(0);
    for (const q of calls) {
      expect(q.get("category")).toBe(`c${partnerN}`);
      expect(q.get("limit")).toBe("8");
    }
    // Exactly the first 8 of the partner category, in the listing order.
    const names = (await section.locator("h3").allInnerTexts()).filter((n) => n.includes("Item"));
    expect(names).toEqual(Array.from({ length: 8 }, (_, i) => `${partner} Item ${i + 1}`));
  });
}

test("PB-E2 the category page still asks for the whole category (limit is optional, other callers unchanged)", async ({ page }) => {
  const calls = await setup(page);
  await page.goto("/category/bedsheets");
  await expect(page.getByText("Bedsheets Item 12").first()).toBeVisible({ timeout: 60_000 });
  expect(calls.length).toBeGreaterThan(0);
  for (const q of calls) {
    expect(q.get("category")).toBe("c1");
    expect(q.has("limit")).toBe(false);
  }
});

import { test, expect } from "@playwright/test";

// PDP audit 2026-12-02, PR-1 (PDP-01 + PDP-03, option b).
// - "You may also like" comes from GET /products/:id/related (max 8,
//   ranked on the server), not the whole category (484 KB on Bedsheets).
//   The page shows the server's order as is.
// - Recently Viewed loads with ONE GET /products/batch?ids=... instead of
//   one GET /products/:id per remembered product.
// All API calls are mocked; every non-GET is aborted.

test.setTimeout(120_000);

const CATEGORY = { _id: "c1", name: "Bedsheets", nameHi: "बेडशीट", slug: "bedsheets", isActive: true, image: "" };
const product = (n, extra = {}) => ({
  _id: `p${n}`,
  name: `Test Bedsheet ${n}`,
  nameHi: `टेस्ट बेडशीट ${n}`,
  fabric: `Cotton ${n}`,
  fabricHi: `सूती ${n}`,
  gsm: `${100 + n} GSM`,
  gsmHi: `${100 + n} जीएसएम`,
  slug: `test-bedsheet-${n}`,
  price: 500 + n,
  oldPrice: 0,
  stock: 5,
  isActive: true,
  image: "",
  images: [],
  rating: 5,
  category: CATEGORY,
  subcategories: [],
  variants: [],
  averageRating: 0,
  totalReviews: 0,
  createdAt: new Date(Date.now() - n * 86400000).toISOString(),
  ...extra,
});
const ALL = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [`p${n}`, product(n)]));

async function setup(page, { recent = [], lang = "en" } = {}) {
  const apiCalls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    const p = url.pathname;
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    apiCalls.push(p + url.search);
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (p === "/api/categories") return json({ categories: [CATEGORY] });
    if (p === "/api/subcategories") return json({ subcategories: [] });
    if (p === "/api/settings") return json({ settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [], bundleRules: [] } });
    if (p === "/api/rewards/public") {
      return json({ loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 0.1, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } });
    }
    // Server-ranked: p5, p3, p6, p4, p2 (not the newest-first category order).
    if (p === "/api/products/p1/related") return json({ products: [ALL.p5, ALL.p3, ALL.p6, ALL.p4, ALL.p2] });
    if (p === "/api/products/batch") {
      const ids = (url.searchParams.get("ids") || "").split(",");
      return json({ products: ids.map((id) => ALL[id]).filter(Boolean) });
    }
    const one = p.match(/^\/api\/products\/(p\d)$/);
    if (one) return json({ product: ALL[one[1]] });
    if (p.startsWith("/api/reviews/product/")) return json({ reviews: [], totalReviews: 0, averageRating: 0 });
    // The whole category: what the old code fetched for "You may also like".
    if (p === "/api/products") return json({ products: Object.values(ALL) });
    return json({ products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [] });
  });
  await page.addInitScript(({ recent, lang }) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    localStorage.setItem("recentlyViewedProducts", JSON.stringify(recent));
    window.gtag = () => {};
  }, { recent, lang });
  return apiCalls;
}

const relatedSection = (page) => page.locator("div.mt-16", { has: page.getByText("You may also like") });

test("PR1-E1 'You may also like' uses the related endpoint, in the server's order, not the whole category", async ({ page }) => {
  const calls = await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByText("You may also like")).toBeVisible({ timeout: 60_000 });
  const names = await relatedSection(page).locator("h3").allInnerTexts();
  expect(names.filter((n) => /Test Bedsheet/.test(n))).toEqual(["Test Bedsheet 5", "Test Bedsheet 3", "Test Bedsheet 6", "Test Bedsheet 4", "Test Bedsheet 2"]);
  expect(calls).toContain("/api/products/p1/related");
  expect(calls.filter((c) => c.startsWith("/api/products?category="))).toEqual([]);
});

test("PR1-E2 Recently Viewed loads with one batch call, in the remembered order, without the current product", async ({ page }) => {
  const calls = await setup(page, { recent: ["p4", "p1", "p2", "p6"] });
  await page.goto("/product/p1/test-bedsheet-1");
  const section = page.locator("#recently-viewed");
  await expect(section).toBeVisible({ timeout: 60_000 });
  const names = await section.locator("h3").allInnerTexts();
  expect(names.filter((n) => /Test Bedsheet/.test(n))).toEqual(["Test Bedsheet 4", "Test Bedsheet 2", "Test Bedsheet 6"]);
  // Dev StrictMode runs the effect twice (production: once), so every
  // batch call is checked rather than counting exactly one.
  const batch = calls.filter((c) => c.startsWith("/api/products/batch"));
  expect(batch.length).toBeGreaterThan(0);
  expect(new Set(batch)).toEqual(new Set(["/api/products/batch?ids=p4%2Cp2%2Cp6"]));
  expect(calls.filter((c) => /^\/api\/products\/p[246]$/.test(c))).toEqual([]);
});

// The compare table takes the first 3 related products. They are now the
// most relevant 3, in the server order; fabric and GSM still come from the
// card, in the page language.
for (const [lang, heading, nameOf, fabricOf, gsmOf, fabricLabel, gsmLabel] of [
  ["en", "Compare with similar products", (n) => `Test Bedsheet ${n}`, (n) => `Cotton ${n}`, (n) => `${100 + n} GSM`, "Fabric", "GSM"],
  ["hi", "समान प्रोडक्ट से तुलना करें", (n) => `टेस्ट बेडशीट ${n}`, (n) => `सूती ${n}`, (n) => `${100 + n} जीएसएम`, "फैब्रिक", "GSM"],
]) {
  test(`PR1-E3 compare table (${lang}): this product + the first 3 related, with fabric and GSM`, async ({ page }) => {
    await setup(page, { lang });
    // The app picks Hindi from the /hi/ URL, not only from localStorage.
    await page.goto(lang === "hi" ? "/hi/product/p1/test-bedsheet-1" : "/product/p1/test-bedsheet-1");
    const section = page.locator("div.mt-16", { has: page.getByText(heading) });
    await expect(section).toBeVisible({ timeout: 60_000 });
    const head = await section.locator("thead th p").allInnerTexts();
    expect(head).toEqual([1, 5, 3, 6].map(nameOf));
    const row = async (label) => section.locator("tbody tr", { has: page.getByText(label, { exact: true }) }).locator("td").allInnerTexts();
    expect((await row(fabricLabel)).slice(1)).toEqual([1, 5, 3, 6].map(fabricOf));
    expect((await row(gsmLabel)).slice(1)).toEqual([1, 5, 3, 6].map(gsmOf));
  });
}

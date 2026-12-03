import { test, expect } from "@playwright/test";

// Merchandising audit 2026-11-28, Phase 0 (Option a):
// - the category filter "4★ & above" read Product.rating, a static default
//   of 5 on every product, so it filtered nothing and suggested ratings
//   that don't exist: removed (desktop sidebar and mobile drawer);
// - GA4 had no product-list impressions; category/subcategory pages and
//   the product page's "You may also like" now send view_item_list once
//   per list, with the products in the order shown;
// - the homepage is untouched (Option a): it sends no view_item_list.
// All API calls are mocked; every non-GET is aborted. gtag is not loaded
// on localhost, so a recording stub stands in for it.

test.setTimeout(120_000);

const CATEGORY = { _id: "c1", name: "Bedsheets", nameHi: "बेडशीट", slug: "bedsheets", isActive: true, image: "" };
const product = (n, extra = {}) => ({
  _id: `p${n}`,
  name: `Test Bedsheet ${n}`,
  slug: `test-bedsheet-${n}`,
  price: 500 + n,
  oldPrice: 0,
  stock: 5,
  image: "",
  images: [],
  rating: 5,
  category: CATEGORY,
  subcategories: [],
  variants: [],
  createdAt: new Date(Date.now() - n * 86400000).toISOString(),
  ...extra,
});
const PRODUCTS = [1, 2, 3, 4, 5, 6].map((n) => product(n));

async function setup(page, { lang = "en" } = {}) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    const p = url.pathname;
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (p === "/api/categories") return json({ categories: [CATEGORY] });
    if (p === "/api/subcategories") return json({ subcategories: [] });
    if (p === "/api/settings") return json({ settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [], bundleRules: [] } });
    if (p === "/api/rewards/public") {
      return json({ loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 0.1, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } });
    }
    if (p === "/api/products/p1") return json({ product: PRODUCTS[0] });
    // "You may also like" (PDP PR-1): the server never returns p1 itself.
    if (p === "/api/products/p1/related") return json({ products: PRODUCTS.slice(1) });
    if (p.startsWith("/api/reviews/product/")) return json({ reviews: [], totalReviews: 0, averageRating: 0 });
    if (p === "/api/products") return json({ products: PRODUCTS });
    return json({ products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [] });
  });
  await page.addInitScript((lang) => {
    if (!localStorage.getItem("language")) localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.__ga = [];
    window.gtag = (...args) => window.__ga.push(args);
  }, lang);
}

const listEvents = (page) =>
  page.evaluate(() => window.__ga.filter((a) => a[0] === "event" && a[1] === "view_item_list").map((a) => a[2]));

const scrollThrough = async (page) => {
  for (const y of [400, 1200, 2400, 0, 2400]) {
    await page.mouse.wheel(0, y);
    await page.waitForTimeout(150);
  }
};

test("P0-E1 category page: no rating filter (desktop sidebar)", async ({ page }) => {
  await setup(page);
  await page.goto("/category/bedsheets");
  await expect(page.getByText("Test Bedsheet 1").first()).toBeVisible();
  await expect(page.getByText("4★ & above")).toHaveCount(0);
});

test("P0-E1b category page: no rating filter in the mobile filter drawer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await setup(page);
  await page.goto("/category/bedsheets");
  await expect(page.getByText("Test Bedsheet 1").first()).toBeVisible();
  await page.getByRole("button", { name: /^Filters?/ }).first().click();
  await expect(page.getByText("4★ & above")).toHaveCount(0);
});

test("P0-E2 category page sends view_item_list once, products in the order shown", async ({ page }) => {
  await setup(page);
  await page.goto("/category/bedsheets");
  await expect(page.getByText("Test Bedsheet 1").first()).toBeVisible();
  // Down past the grid, back to the top, and down again: still one event.
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
  }
  await expect.poll(async () => (await listEvents(page)).length).toBe(1);
  const [event] = await listEvents(page);
  expect(event.item_list_id).toBe("category_bedsheets");
  expect(event.items.map((i) => i.item_id)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
  expect(event.items.map((i) => i.index)).toEqual([0, 1, 2, 3, 4, 5]);
});

test("P0-E3 product page 'You may also like' sends view_item_list once", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByText("You may also like")).toBeVisible({ timeout: 60_000 });
  // Into view, away (top of the page), and back again: still one event.
  for (let i = 0; i < 3; i++) {
    await page.getByText("You may also like").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
  }
  await expect.poll(async () => (await listEvents(page)).filter((e) => e.item_list_id === "product_related").length).toBe(1);
  const related = (await listEvents(page)).find((e) => e.item_list_id === "product_related");
  expect(related.items.map((i) => i.item_id)).not.toContain("p1");
});

test("P0-E4 guard (Option a): the homepage sends no view_item_list", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await scrollThrough(page);
  await page.waitForTimeout(1500);
  expect(await listEvents(page)).toEqual([]);
});

// Phase 0 CTR fix (2026-12-02): a click on a product in a list carries the
// same item_list_id as that list's impression, so GA4 can relate clicks to
// impressions per list (itemsClickedInList). item_list_name stays the
// existing "product_list" so earlier reports keep working.
const selectEvents = (page) =>
  page.evaluate(() => window.__ga.filter((a) => a[0] === "event" && a[1] === "select_item").map((a) => a[2]));

test("P0-E5 a click on a category product sends select_item with the list's item_list_id", async ({ page }) => {
  await setup(page);
  await page.goto("/category/bedsheets");
  await expect(page.getByText("Test Bedsheet 2").first()).toBeVisible({ timeout: 60_000 });
  await page.getByText("Test Bedsheet 2").first().click();
  await expect.poll(async () => (await selectEvents(page)).length).toBeGreaterThan(0);
  const [event] = await selectEvents(page);
  expect(event.item_list_id).toBe("category_bedsheets");
  expect(event.item_list_name).toBe("product_list");
  expect(event.items[0].item_id).toBe("p2");
});

test("P0-E6 a click on a 'You may also like' product sends select_item with item_list_id product_related", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByText("You may also like")).toBeVisible({ timeout: 60_000 });
  const related = page.locator("div.mt-16", { has: page.getByText("You may also like") });
  await related.getByText("Test Bedsheet 3").first().click();
  await expect.poll(async () => (await selectEvents(page)).length).toBeGreaterThan(0);
  const [event] = await selectEvents(page);
  expect(event.item_list_id).toBe("product_related");
  expect(event.items[0].item_id).toBe("p3");
});

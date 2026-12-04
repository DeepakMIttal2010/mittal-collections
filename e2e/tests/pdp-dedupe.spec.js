import { test, expect } from "@playwright/test";

// PDP audit 2026-12-02, PR-2 (PDP-02): the product page fetched reviews
// twice (ProductDetails + ProductReviews) and questions twice
// (ProductDetails + ProductQuestions). The two components now fetch once and
// report to the page through onLoaded; the page's rating line and FAQ
// JSON-LD read from that.
//
// Runs against the vite dev server (CI) and against a production build
// (vite preview). Dev React StrictMode mounts every component, runs its
// effects, cleans up and runs them again, so each component fetches twice in
// dev and once in production: fetchesPerMount() gives the number to expect.
// The old page-level duplicate fetch would make it 4 in dev and 2 in
// production, so the claim "no duplicate fetch" holds in both.
// All API calls are mocked; every non-GET is aborted.

test.setTimeout(120_000);

const CATEGORY = { _id: "c1", name: "Bedsheets", nameHi: "बेडशीट", slug: "bedsheets", isActive: true, image: "" };
const product = (n) => ({
  _id: `p${n}`,
  name: `Test Bedsheet ${n}`,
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
});
const ALL = Object.fromEntries([1, 2, 3].map((n) => [`p${n}`, product(n)]));

// Distinct stats per product so a page can't show another product's numbers.
const REVIEWS = {
  p1: { averageRating: 4.5, totalReviews: 2 },
  p3: { averageRating: 3, totalReviews: 1 },
};
const reviewsBody = (id) => {
  const s = REVIEWS[id] || { averageRating: 0, totalReviews: 0 };
  return {
    success: true,
    ...s,
    reviews: Array.from({ length: s.totalReviews }, (_, i) => ({
      _id: `r-${id}-${i}`,
      rating: Math.round(s.averageRating),
      content: `Review text ${id} ${i}`,
      createdAt: new Date().toISOString(),
      user: { name: "Asha" },
      images: [],
    })),
  };
};
const QUESTIONS = {
  p1: [{ _id: "q1", question: "Is it machine washable?", answer: "Yes, cold wash." }],
  p3: [],
};

// failIds: products whose reviews and questions requests answer with an error.
// holdIds: products whose reviews and questions requests stay pending until
// calls.release() is called (a slow network).
async function setup(page, { failIds = [], holdIds = [] } = {}) {
  const calls = [];
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  calls.release = release;
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    const p = url.pathname;
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    calls.push(p);
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (p === "/api/categories") return json({ categories: [CATEGORY] });
    if (p === "/api/subcategories") return json({ subcategories: [] });
    if (p === "/api/settings") return json({ settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [], bundleRules: [] } });
    if (p === "/api/rewards/public") {
      return json({ loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 0.1, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } });
    }
    const rel = p.match(/^\/api\/products\/(p\d)\/related$/);
    if (rel) return json({ products: [ALL.p3, ALL.p2].filter((x) => x._id !== rel[1]) });
    const rev = p.match(/^\/api\/reviews\/product\/(p\d)$/);
    if (rev && holdIds.includes(rev[1])) await gate;
    if (rev && failIds.includes(rev[1])) return route.fulfill({ status: 500, json: { success: false, message: "Server Error" } });
    if (rev) return route.fulfill({ json: reviewsBody(rev[1]) });
    const q = p.match(/^\/api\/questions\/product\/(p\d)$/);
    if (q && holdIds.includes(q[1])) await gate;
    if (q && failIds.includes(q[1])) return route.fulfill({ status: 500, json: { success: false, message: "Server Error" } });
    if (q) return json({ questions: QUESTIONS[q[1]] || [] });
    const one = p.match(/^\/api\/products\/(p\d)$/);
    if (one) return json({ product: ALL[one[1]] });
    return json({ products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("language", "en");
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.gtag = () => {};
  });
  return calls;
}

const count = (calls, re) => calls.filter((c) => re.test(c)).length;
// Call after page.goto(): the dev server serves /@vite/client, a build does not.
const fetchesPerMount = (page) =>
  page.evaluate(() => (document.querySelector('script[src*="/@vite/client"]') ? 2 : 1));
const jsonLdTypes = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent).join("\n"),
  );

test("PR2-E1 reviews and questions are each fetched exactly once", async ({ page }) => {
  const calls = await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByText("Review text p1 0")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Is it machine washable?").first()).toBeVisible();
  // Nothing more is requested once the page is idle, then count.
  await page.waitForLoadState("networkidle");
  const n = await fetchesPerMount(page);
  expect(count(calls, /^\/api\/reviews\/product\/p1$/)).toBe(n);
  expect(count(calls, /^\/api\/questions\/product\/p1$/)).toBe(n);
});

test("PR2-E2 the rating line under the title still shows the reviews' average and count", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByText("4.5 (2)")).toBeVisible({ timeout: 60_000 });
});

test("PR2-E3 FAQ structured data is still built from the product's questions", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect.poll(async () => await jsonLdTypes(page), { timeout: 60_000 }).toContain("FAQPage");
  expect(await jsonLdTypes(page)).toContain("Is it machine washable?");
});

test("PR2-E4 product A to product B: one fetch each, and B shows its own rating", async ({ page }) => {
  const calls = await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByText("4.5 (2)")).toBeVisible({ timeout: 60_000 });
  const related = page.locator("div.mt-16", { has: page.getByText("You may also like") });
  await related.getByText("Test Bedsheet 3").first().click();
  await expect(page.getByText("3.0 (1)")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("4.5 (2)")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  const n = await fetchesPerMount(page);
  for (const id of ["p1", "p3"]) {
    expect(count(calls, new RegExp(`^/api/reviews/product/${id}$`))).toBe(n);
    expect(count(calls, new RegExp(`^/api/questions/product/${id}$`))).toBe(n);
  }
  // B has no questions: A's FAQ must not leak onto B's structured data.
  await expect.poll(async () => await jsonLdTypes(page)).not.toContain("Is it machine washable?");
});

test("PR2-E5 product A to product B when B's reviews and questions FAIL: nothing of A stays on B", async ({ page }) => {
  const calls = await setup(page, { failIds: ["p3"] });
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByText("4.5 (2)")).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => await jsonLdTypes(page)).toContain("Is it machine washable?");
  const related = page.locator("div.mt-16", { has: page.getByText("You may also like") });
  await related.getByText("Test Bedsheet 3").first().click();
  // B is on screen and both of its requests have been answered (with errors).
  await expect(page.getByRole("heading", { level: 1, name: "Test Bedsheet 3" })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => count(calls, /^\/api\/reviews\/product\/p3$/)).toBeGreaterThan(0);
  await expect.poll(() => count(calls, /^\/api\/questions\/product\/p3$/)).toBeGreaterThan(0);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("4.5 (2)")).toHaveCount(0);
  await expect.poll(async () => await jsonLdTypes(page)).not.toContain("Is it machine washable?");
});

test("PR2-E6 A's slow answers arriving after B is open (and B failed) leave nothing of A on B", async ({ page }) => {
  const calls = await setup(page, { failIds: ["p3"], holdIds: ["p1"] });
  await page.goto("/product/p1/test-bedsheet-1");
  const n = await fetchesPerMount(page);
  // A's reviews and questions are requested but held (slow network): n each
  // (2 each in dev StrictMode, so 4 held requests there).
  await expect.poll(() => count(calls, /^\/api\/reviews\/product\/p1$/)).toBe(n);
  await expect.poll(() => count(calls, /^\/api\/questions\/product\/p1$/)).toBe(n);
  const related = page.locator("div.mt-16", { has: page.getByText("You may also like") });
  await related.getByText("Test Bedsheet 3").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Test Bedsheet 3" })).toBeVisible({ timeout: 60_000 });
  // B is open and both of its requests have been answered (with errors).
  await expect.poll(() => count(calls, /^\/api\/reviews\/product\/p3$/)).toBeGreaterThan(0);
  await expect.poll(() => count(calls, /^\/api\/questions\/product\/p3$/)).toBeGreaterThan(0);
  // Only now do ALL of A's held answers arrive; wait for every one of them.
  let aAnswered = 0;
  page.on("response", (r) => {
    if (/\/api\/(reviews|questions)\/product\/p1$/.test(new URL(r.url()).pathname)) aAnswered++;
  });
  calls.release();
  await expect.poll(() => aAnswered).toBe(2 * n);
  // Let React commit whatever those answers set.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText("4.5 (2)")).toHaveCount(0);
  await expect.poll(async () => await jsonLdTypes(page)).not.toContain("Is it machine washable?");
});

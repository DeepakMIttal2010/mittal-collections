import { test, expect } from "@playwright/test";

// Bulk / distribution WhatsApp box on low-priced blankets (2026-12-31). All API calls are mocked and
// every non-GET is aborted; the WhatsApp link is only read, never opened.
test.setTimeout(120_000);

const PHONE = "9876543210";
const BLANKET = {
  _id: "b1", name: "Purple Mandala Blanket", nameHi: "बैंगनी मंडला कंबल", slug: "purple-mandala", brand: "Paris Royale", price: 380, oldPrice: 0, stock: 1,
  isActive: true, image: "", images: [], category: { _id: "c1", name: "Blankets", nameHi: "कंबल", slug: "blankets" }, subcategories: [], variants: [],
  averageRating: 0, totalReviews: 0, createdAt: "2026-12-31T10:00:00.000Z",
};

async function setup(page, { product = {}, phone = PHONE, lang = "en" } = {}) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (!url.pathname.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (url.pathname === "/api/settings") return json({ settings: { freeShippingThreshold: 499, deliveryFee: 0, codCharge: 50, shippingTiers: [], bundleRules: [], phone } });
    if (url.pathname === "/api/products/b1") return json({ product: { ...BLANKET, ...product } });
    return json({ products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [], coupon: null, totalReviews: 0, averageRating: 0 });
  });
  await page.addInitScript((lang) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.__ga = [];
    window.gtag = (...args) => window.__ga.push(args);
  }, lang);
}
const box = (page) => page.getByTestId("bulk-enquiry");
const heading = (page) => page.getByRole("heading", { level: 1 });

test("BE-E1 Paris Royale blanket: box with a pre-filled bulk message, one GA event without personal data", async ({ page }) => {
  await setup(page);
  await page.goto("/product/b1/purple-mandala");
  await expect(box(page)).toContainText("Need blankets in bulk for donation or distribution?", { timeout: 60_000 });
  await expect(box(page)).toContainText("Bulk orders may be available in assorted colours and designs. Contact us on WhatsApp for bulk pricing, quantity and availability.");
  const link = box(page).getByRole("link", { name: "Bulk order on WhatsApp" });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  const href = new URL(await link.getAttribute("href"));
  expect(href.origin + href.pathname).toBe(`https://wa.me/91${PHONE}`);
  const text = href.searchParams.get("text");
  expect(text).toContain("distribution / bulk order");
  expect(text).toContain("Product: *Purple Mandala Blanket*");
  expect(text).toContain("https://www.mittalcollections.com/product/b1/purple-mandala");
  expect(text).toContain("Kitne piece chahiye:");
  expect(text).not.toContain("380");
  await link.evaluate((a) => { a.addEventListener("click", (e) => e.preventDefault()); a.click(); });
  const events = await page.evaluate(() => window.__ga.filter((a) => a[1] === "whatsapp_enquiry_click").map((a) => a[2]));
  expect(events).toHaveLength(1);
  expect(events[0].source).toBe("bulk_blanket");
  expect(JSON.stringify(events[0])).not.toContain(PHONE);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("BE-E2 Hindi page shows Hindi text and the Hindi product link", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/hi/product/b1/purple-mandala");
  await expect(box(page)).toContainText("दान या वितरण के लिए कंबल अधिक मात्रा में चाहिए?", { timeout: 60_000 });
  await expect(box(page)).toContainText("बल्क ऑर्डर में अलग-अलग रंग और डिज़ाइन मिल सकते हैं। बल्क रेट, मात्रा और उपलब्धता के लिए WhatsApp करें।");
  const href = await box(page).getByRole("link", { name: "WhatsApp पर बल्क ऑर्डर करें" }).getAttribute("href");
  expect(new URL(href).searchParams.get("text")).toContain("/hi/product/b1/purple-mandala");
});

test("BE-E3 out of stock: the box still works", async ({ page }) => {
  await setup(page, { product: { stock: 0 } });
  await page.goto("/product/b1/purple-mandala");
  await expect(box(page).getByRole("link")).toBeVisible({ timeout: 60_000 });
});

for (const [name, opts] of [
  ["another blanket brand", { product: { brand: "Shilay" } }],
  ["same brand in another category", { product: { category: { _id: "c2", name: "Bedsheets", slug: "bedsheets" } } }],
  ["no brand", { product: { brand: "" } }],
  ["no shop phone", { phone: "" }],
])
  test(`BE-E4 no box: ${name}`, async ({ page }) => {
    await setup(page, opts);
    await page.goto("/product/b1/purple-mandala");
    await expect(heading(page)).toContainText("Purple Mandala Blanket", { timeout: 60_000 });
    if (opts.phone !== "") await expect(page.getByRole("link", { name: "Ask on WhatsApp" })).toBeVisible();
    await expect(box(page)).toHaveCount(0);
  });

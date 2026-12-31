import { test, expect } from "@playwright/test";

// Bulk gifting WhatsApp box for the Book Fold (gift box) bedsheets, on the product pages and on that
// category page, and the bulk box on the main Comforters page (2026-12-31). All API calls are mocked and every non-GET is aborted; the WhatsApp link
// is only read, never opened.
test.setTimeout(120_000);

const PHONE = "9876543210";
const CATEGORY = { _id: "c1", name: "Bedsheets", nameHi: "बेडशीट", slug: "bedsheets", isActive: true, image: "" };
const sub = (id, name, nameHi, slug) => ({ _id: id, name, nameHi, slug, category: CATEGORY, groupLabel: "Type", displayOrder: 1, isActive: true });
const BOOK_FOLD = sub("s1", "Book Fold Packaging", "बुक फोल्ड पैकेजिंग", "book-fold-packaging");
const OTHER = sub("s2", "Floral Bedsheets", "फ्लोरल बेडशीट", "floral-bedsheets");
const BEDSHEET = {
  _id: "g1", name: "Purple Grey Bedsheet", nameHi: "पर्पल ग्रे बेडशीट", slug: "purple-grey", brand: "Dev D'Decor", price: 561, oldPrice: 0, stock: 1,
  isActive: true, image: "", images: [], category: CATEGORY, subcategories: [OTHER, BOOK_FOLD], variants: [], averageRating: 0, totalReviews: 0,
  createdAt: "2026-11-01T10:00:00.000Z",
};
const COMFORTERS = { _id: "c2", name: "Comforters", nameHi: "कंफर्टर", slug: "comforters", isActive: true, image: "" };
const DOUBLE_BED = { ...sub("s3", "Double Bed Size", "डबल बेड साइज़", "double-bed-size"), category: COMFORTERS };
const COMFORTER = { category: COMFORTERS, subcategories: [DOUBLE_BED] };
const TEXT_EN = "Bulk orders may be available in assorted colours and designs. Contact us on WhatsApp for bulk pricing, quantity and availability.";
const TEXT_HI = "बल्क ऑर्डर में अलग-अलग रंग और डिज़ाइन मिल सकते हैं। बल्क रेट, मात्रा और उपलब्धता के लिए WhatsApp करें।";

async function setup(page, { product = {}, phone = PHONE, lang = "en" } = {}) {
  const item = { ...BEDSHEET, ...product };
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (!url.pathname.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (url.pathname === "/api/settings") return json({ settings: { freeShippingThreshold: 499, deliveryFee: 0, codCharge: 50, shippingTiers: [], bundleRules: [], phone } });
    if (url.pathname === "/api/products/g1") return json({ product: item });
    return json({ products: [item], categories: [CATEGORY, COMFORTERS], subcategories: [BOOK_FOLD, OTHER, DOUBLE_BED], banners: [], articles: [], reviews: [], questions: [], sections: [], coupon: null, totalReviews: 0, averageRating: 0 });
  });
  await page.addInitScript((lang) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.__ga = [];
    window.gtag = (...args) => window.__ga.push(args);
  }, lang);
}
const box = (page) => page.getByTestId("bulk-enquiry");
const textOf = async (page) => new URL(await box(page).getByRole("link").getAttribute("href")).searchParams.get("text");
const clickSource = async (page) => {
  await box(page).getByRole("link").evaluate((a) => { a.addEventListener("click", (e) => e.preventDefault()); a.click(); });
  return page.evaluate(() => window.__ga.filter((a) => a[1] === "whatsapp_enquiry_click").map((a) => a[2].source));
};
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("BB-E1 Book Fold bedsheet page: gifting box, pre-filled bedsheet message, own GA source", async ({ page }) => {
  await setup(page);
  await page.goto("/product/g1/purple-grey");
  await expect(box(page)).toContainText("Need bedsheets in bulk for gifting?", { timeout: 60_000 });
  await expect(box(page)).toContainText(TEXT_EN);
  await expect(box(page)).not.toContainText(/blanket|donation/i);
  expect(await box(page).getByRole("link").getAttribute("href")).toContain(`https://wa.me/91${PHONE}?text=`);
  const text = await textOf(page);
  expect(text).toContain("gifting / bulk order ke liye bedsheets");
  expect(text).toContain("Product: *Purple Grey Bedsheet*");
  expect(text).toContain("https://www.mittalcollections.com/product/g1/purple-grey");
  expect(text).not.toContain("561");
  expect(await clickSource(page)).toEqual(["bulk_bedsheet"]);
  expect(await noSideScroll(page)).toBe(true);
});

test("BB-E2 Hindi bedsheet page", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/hi/product/g1/purple-grey");
  await expect(box(page)).toContainText("गिफ्ट देने के लिए बेडशीट अधिक मात्रा में चाहिए?", { timeout: 60_000 });
  await expect(box(page)).toContainText(TEXT_HI);
});

test("BB-E3 Book Fold category page: one box below the products, message names the collection", async ({ page }) => {
  await setup(page);
  await page.goto("/category/bedsheets/book-fold-packaging");
  await expect(box(page)).toHaveCount(1, { timeout: 60_000 });
  await expect(box(page)).toContainText("Need bedsheets in bulk for gifting?");
  const card = await page.getByText("Purple Grey Bedsheet").first().boundingBox();
  expect((await box(page).boundingBox()).y).toBeGreaterThan(card.y);
  const text = await textOf(page);
  expect(text).toContain("Collection: *Bedsheets - Book Fold Packaging*");
  expect(text).toContain("https://www.mittalcollections.com/category/bedsheets/book-fold-packaging");
  expect(await clickSource(page)).toEqual(["bulk_bedsheet_category"]);
  expect(await noSideScroll(page)).toBe(true);
});

test("BB-E4 Hindi category page links to the Hindi collection", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/hi/category/bedsheets/book-fold-packaging");
  await expect(box(page)).toContainText("गिफ्ट देने के लिए बेडशीट", { timeout: 60_000 });
  expect(await textOf(page)).toContain("/hi/category/bedsheets/book-fold-packaging");
});

test("BB-E6 main Comforters page: comforter box below the products, own message and GA source", async ({ page }) => {
  await setup(page, { product: COMFORTER });
  await page.goto("/category/comforters");
  await expect(box(page)).toHaveCount(1, { timeout: 60_000 });
  await expect(box(page)).toContainText("Need comforters in bulk?");
  await expect(box(page)).toContainText(TEXT_EN);
  const card = await page.getByText("Purple Grey Bedsheet").first().boundingBox();
  expect((await box(page).boundingBox()).y).toBeGreaterThan(card.y);
  const text = await textOf(page);
  expect(text).toContain("bulk order ke liye comforters");
  expect(text).toContain("Collection: *Comforters*");
  expect(text).toMatch(/Collection link: https:\/\/www\.mittalcollections\.com\/category\/comforters\n/);
  expect(await clickSource(page)).toEqual(["bulk_comforter_category"]);
  expect(await noSideScroll(page)).toBe(true);
});

test("BB-E7 Hindi Comforters page", async ({ page }) => {
  await setup(page, { product: COMFORTER, lang: "hi" });
  await page.goto("/hi/category/comforters");
  await expect(box(page)).toContainText("कंफर्टर अधिक मात्रा में चाहिए?", { timeout: 60_000 });
  await expect(box(page)).toContainText(TEXT_HI);
});

for (const [name, path, opts] of [
  ["a comforter size page", "/category/comforters/double-bed-size", { product: COMFORTER }],
  ["a comforter product page", "/product/g1/purple-grey", { product: COMFORTER }],
  ["a bedsheet that is not Book Fold", "/product/g1/purple-grey", { product: { subcategories: [OTHER] } }],
  ["another bedsheet category page", "/category/bedsheets/floral-bedsheets", {}],
  ["the main Bedsheets page", "/category/bedsheets", {}],
  ["no shop phone", "/category/bedsheets/book-fold-packaging", { phone: "" }],
])
  test(`BB-E5 no box: ${name}`, async ({ page }) => {
    await setup(page, opts);
    await page.goto(path);
    await expect(page.getByText("Purple Grey Bedsheet").first()).toBeVisible({ timeout: 60_000 });
    await expect(box(page)).toHaveCount(0);
  });

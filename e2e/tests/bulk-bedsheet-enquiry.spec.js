import { test, expect } from "@playwright/test";

// Bulk gifting WhatsApp box for the Book Fold (gift box) bedsheets, on the product pages and on that
// category page, and the bulk box on the main Comforters page (2026-12-31). All API calls are mocked and every non-GET is aborted; the WhatsApp link
// is only read, never opened.
test.setTimeout(120_000);

const PHONE = "9876543210";
const CATEGORY = { _id: "c1", name: "Bedsheets", nameHi: "बेडशीट", slug: "bedsheets", description: "Bedsheet description", descriptionHi: "बेडशीट विवरण", isActive: true, image: "" };
const sub = (id, name, nameHi, slug) => ({ _id: id, name, nameHi, slug, category: CATEGORY, groupLabel: "Type", displayOrder: 1, isActive: true });
const BOOK_FOLD = sub("s1", "Book Fold Packaging", "बुक फोल्ड पैकेजिंग", "book-fold-packaging");
const OTHER = sub("s2", "Floral Bedsheets", "फ्लोरल बेडशीट", "floral-bedsheets");
const BEDSHEET = {
  _id: "g1", name: "Purple Grey Bedsheet", nameHi: "पर्पल ग्रे बेडशीट", slug: "purple-grey", brand: "Dev D'Decor", price: 561, oldPrice: 0, stock: 1,
  isActive: true, image: "", images: [], category: CATEGORY, subcategories: [OTHER, BOOK_FOLD], variants: [], averageRating: 0, totalReviews: 0,
  createdAt: "2026-11-01T10:00:00.000Z",
};
const COMFORTERS = { _id: "c2", name: "Comforters", nameHi: "कंफर्टर", slug: "comforters", description: "Comforter description", descriptionHi: "कंफर्टर विवरण", isActive: true, image: "" };
const DOUBLE_BED = { ...sub("s3", "Double Bed Size", "डबल बेड साइज़", "double-bed-size"), category: COMFORTERS };
const COMFORTER = { category: COMFORTERS, subcategories: [DOUBLE_BED] };
const TEXT_EN = "Bulk orders may be available in assorted colours and designs. Contact us on WhatsApp for bulk pricing, quantity and availability.";
const TEXT_HI = "बल्क ऑर्डर में अलग-अलग रंग और डिज़ाइन मिल सकते हैं। बल्क रेट, मात्रा और उपलब्धता के लिए WhatsApp करें।";

async function setup(page, { product = {}, phone = PHONE, lang = "en", description = true } = {}) {
  const categories = [CATEGORY, COMFORTERS].map((c) => (description ? c : { ...c, description: "", descriptionHi: "" }));
  const item = { ...BEDSHEET, ...product };
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (!url.pathname.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (url.pathname === "/api/settings") return json({ settings: { freeShippingThreshold: 499, deliveryFee: 0, codCharge: 50, shippingTiers: [], bundleRules: [], phone } });
    if (url.pathname === "/api/products/g1") return json({ product: item });
    return json({ products: [item], categories, subcategories: [BOOK_FOLD, OTHER, DOUBLE_BED], banners: [], articles: [], reviews: [], questions: [], sections: [], coupon: null, totalReviews: 0, averageRating: 0 });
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
// One box above every filter link and the products: right of the title and description from 1024px, below them on smaller screens.
const expectAtTop = async (page, description) => {
  await expect(box(page)).toHaveCount(1);
  const top = async (locator) => (await locator.first().boundingBox()).y;
  const card = await box(page).boundingBox();
  const y = card.y;
  const left = [page.getByRole("heading", { level: 1 }), ...(description ? [page.locator("p", { hasText: description })] : [])];
  for (const locator of left) {
    const b = await locator.first().boundingBox();
    if (page.viewportSize().width >= 1024) expect(card.x).toBeGreaterThanOrEqual(b.x + b.width);
    else expect(y).toBeGreaterThanOrEqual(b.y + b.height);
  }
  expect(y).toBeLessThan(await top(page.getByRole("link", { name: /^(All|सभी)$/ })));
  expect(y).toBeLessThan(await top(page.locator('a[href*="/product/g1"]')));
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

test("BB-E3 Book Fold category page: one box above the filters and products, message names the collection", async ({ page }) => {
  await setup(page);
  await page.goto("/category/bedsheets/book-fold-packaging");
  await expect(box(page)).toHaveCount(1, { timeout: 60_000 });
  await expect(box(page)).toContainText("Need bedsheets in bulk for gifting?");
  await expectAtTop(page, "Bedsheet description");
  const text = await textOf(page);
  expect(text).toContain("Collection: *Bedsheets - Book Fold Packaging*");
  expect(text).toContain("https://www.mittalcollections.com/category/bedsheets/book-fold-packaging");
  expect(await clickSource(page)).toEqual(["bulk_bedsheet_category"]);
  expect(await noSideScroll(page)).toBe(true);
});

for (const [path, text] of [["/category/bedsheets/book-fold-packaging", "Bedsheet description"], ["/category/comforters", "Comforter description"]])
  test(`BB-E8 no description on ${path}: the box keeps its place`, async ({ page }) => {
    await setup(page, { description: false, product: path.includes("comforters") ? COMFORTER : {} });
    await page.goto(path);
    await expect(box(page)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(text)).toHaveCount(0);
    await expectAtTop(page);
  });

for (const [lang, path, short, long] of [
  ["en", "/category/bedsheets/book-fold-packaging", "WhatsApp us for bulk rate and availability.", TEXT_EN],
  ["hi", "/hi/category/bedsheets/book-fold-packaging", "बल्क रेट और उपलब्धता के लिए WhatsApp करें।", TEXT_HI],
  ["en", "/category/comforters", "WhatsApp us for bulk rate and availability.", TEXT_EN],
  ["hi", "/hi/category/comforters", "बल्क रेट और उपलब्धता के लिए WhatsApp करें।", TEXT_HI],
])
  test(`BB-E9 ${path}: small photo card, short text from 640px, button at least 44px`, async ({ page }) => {
    await setup(page, { lang, product: path.includes("comforters") ? COMFORTER : {} });
    await page.goto(path);
    await expect(box(page)).toBeVisible({ timeout: 60_000 });
    await expect(box(page).getByText(short, { exact: true })).toBeVisible({ visible: page.viewportSize().width >= 640 });
    await expect(box(page).getByText(long, { exact: true })).toHaveCount(0);
    const photo = box(page).getByRole("img", { name: path.includes("comforters") ? /both sides|दोनों साइड/ : /gift pack|गिफ्ट पैक/ });
    await expect.poll(() => photo.evaluate((i) => i.naturalWidth), { timeout: 30_000 }).toBe(320);
    expect(await noSideScroll(page)).toBe(true);
    expect((await box(page).getByRole("link").boundingBox()).height).toBeGreaterThanOrEqual(44);
    // Padding, not height: the heading can wrap to a second line, depending on the font.
    const padding = await box(page).evaluate((e) => {
      const style = getComputedStyle(e);
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
      return { top: parseFloat(style.paddingTop) / root, bottom: parseFloat(style.paddingBottom) / root };
    });
    expect(padding.top).toBeCloseTo(0.75);
    expect(padding.bottom).toBeCloseTo(0.75);
  });

test("BB-E4 Hindi category page links to the Hindi collection", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/hi/category/bedsheets/book-fold-packaging");
  await expect(box(page)).toContainText("गिफ्ट देने के लिए बेडशीट", { timeout: 60_000 });
  await expectAtTop(page, "बेडशीट विवरण");
  expect(await textOf(page)).toContain("/hi/category/bedsheets/book-fold-packaging");
});

test("BB-E6 main Comforters page: comforter box above the filters and products, own message and GA source", async ({ page }) => {
  await setup(page, { product: COMFORTER });
  await page.goto("/category/comforters");
  await expect(box(page)).toHaveCount(1, { timeout: 60_000 });
  await expect(box(page)).toContainText("Need comforters in bulk?");
  await expectAtTop(page, "Comforter description");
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
  await expectAtTop(page, "कंफर्टर विवरण");
});

for (const [name, path, opts] of [
  ["a comforter size page", "/category/comforters/double-bed-size", { product: COMFORTER }],
  ["a comforter product page", "/product/g1/purple-grey", { product: COMFORTER }],
  ["a bedsheet that is not Book Fold", "/product/g1/purple-grey", { product: { subcategories: [OTHER] } }],
  ["another bedsheet category page", "/category/bedsheets/floral-bedsheets", {}],
  ["the main Bedsheets page", "/category/bedsheets", {}],
  ["no shop phone, Book Fold", "/category/bedsheets/book-fold-packaging", { phone: "" }],
  ["no shop phone, Comforters", "/category/comforters", { product: COMFORTER, phone: "" }],
])
  test(`BB-E5 no box: ${name}`, async ({ page }) => {
    await setup(page, opts);
    await page.goto(path);
    await expect(page.getByText("Purple Grey Bedsheet").first()).toBeVisible({ timeout: 60_000 });
    await expect(box(page)).toHaveCount(0);
  });

import { test, expect } from "@playwright/test";

// Bulk card on the Bedsheets, Blankets and Comforters pages, their subcategory pages and /gifting, and the bulk box on comforter
// products (2027-01-01). All API calls are mocked and every non-GET is aborted; the WhatsApp link is
// only read, never opened.
test.setTimeout(120_000);

const PHONE = "9876543210";
const SITE = "https://www.mittalcollections.com";
const category = (id, name, nameHi, slug) => ({ _id: id, name, nameHi, slug, description: `${name} text`, descriptionHi: `${nameHi} विवरण`, isActive: true, image: "" });
const BLANKETS = category("c1", "Blankets", "कंबल", "blankets");
const BEDSHEETS = category("c3", "Bedsheets", "बेडशीट", "bedsheets");
const TOWELS = category("c4", "Towels", "तौलिए", "towels");
const COMFORTERS = category("c2", "Comforters", "कंफर्टर", "comforters");
const sub = (id, parent, name, nameHi, slug) => ({ _id: id, name, nameHi, slug, category: parent, groupLabel: "Size", displayOrder: 1, isActive: true });
const SUBS = [
  sub("s1", COMFORTERS, "Double Bed Size", "डबल बेड साइज़", "double-bed-size"),
  sub("s2", COMFORTERS, "Single Bed Size", "सिंगल बेड साइज़", "single-bed-size"),
  sub("s3", COMFORTERS, "90 x 72 Inches", "90 x 72 इंच", "90-x-72-inches"),
  sub("s4", COMFORTERS, "90 x 50 Inches", "90 x 50 इंच", "90-x-50-inches"),
  sub("s5", COMFORTERS, "Tulip", "ट्यूलिप", "tulip"),
  sub("s6", BLANKETS, "Double Bed Size", "डबल बेड साइज़", "double-bed-size"),
  sub("s7", BLANKETS, "Quilts (Razai)", "रजाई", "quilts-razai"),
  sub("s8", BEDSHEETS, "Floral Bedsheets", "फ्लोरल बेडशीट", "floral-bedsheets"),
  sub("s9", BEDSHEETS, "Winter Flannel Bedsheets", "विंटर फ्लैनल बेडशीट", "winter-flannel-bedsheets"),
  sub("s10", TOWELS, "Bath Towels", "बाथ टॉवल", "bath-towels"),
];
const item = (cat) => ({
  _id: "p1", name: "Blue Item", nameHi: "नीला आइटम", slug: "blue-item", brand: "Tulip", price: 561, oldPrice: 0, stock: 1, isActive: true, image: "", images: [],
  category: cat, subcategories: SUBS.filter((s) => s.category === cat), variants: [], averageRating: 0, totalReviews: 0, createdAt: "2026-11-01T10:00:00.000Z",
});

async function setup(page, { cat = COMFORTERS, lang = "en" } = {}) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (!url.pathname.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (url.pathname === "/api/settings") return json({ settings: { freeShippingThreshold: 499, deliveryFee: 0, codCharge: 50, shippingTiers: [], bundleRules: [], phone: PHONE } });
    if (url.pathname === "/api/products/p1") return json({ product: item(cat) });
    if (url.pathname === "/api/products/gifting") return json({ sections: [{ category: cat, products: [item(cat)] }] });
    return json({ products: [item(cat)], categories: [BLANKETS, COMFORTERS, BEDSHEETS, TOWELS], subcategories: SUBS, banners: [], articles: [], reviews: [], questions: [], sections: [], coupon: null, totalReviews: 0, averageRating: 0 });
  });
  await page.addInitScript((lang) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.__ga = [];
    window.gtag = (...args) => window.__ga.push(args);
  }, lang);
}
const textOf = async (box) => new URL(await box.getByRole("link").getAttribute("href")).searchParams.get("text");
const clickSource = async (page, box) => {
  await box.getByRole("link").evaluate((a) => { a.addEventListener("click", (e) => e.preventDefault()); a.click(); });
  return page.evaluate(() => window.__ga.filter((a) => a[1] === "whatsapp_enquiry_click").map((a) => a[2].source));
};
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
// Right of the title from 1024px, below it on smaller screens; always above the products. Photo loaded, 44px button.
const expectCard = async (page, card, photo) => {
  await expect(card).toHaveCount(1, { timeout: 60_000 });
  const img = card.getByRole("img", { name: photo });
  await expect.poll(() => img.evaluate((i) => i.naturalWidth), { timeout: 30_000 }).toBe(320);
  const b = await card.boundingBox();
  const h1 = await page.getByRole("heading", { level: 1 }).boundingBox();
  if (page.viewportSize().width >= 1024) expect(b.x).toBeGreaterThanOrEqual(h1.x + h1.width);
  else expect(b.y).toBeGreaterThanOrEqual(h1.y + h1.height);
  expect(b.y + b.height).toBeLessThanOrEqual((await page.locator('a[href*="/product/p1"]').first().boundingBox()).y);
  expect((await card.getByRole("link").boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await noSideScroll(page)).toBe(true);
};

// Category or kind -> [photo, purpose line in the message, heading, Hindi heading]
const DONATION = [/Folded blanket|तह किया हुआ कंबल/, "distribution / bulk order ke liye blankets", "Need blankets in bulk for donation", "वितरण के लिए कंबल"];
const QUILT = [/Check pattern quilt|चेक डिज़ाइन की रजाई/, "bulk order ke liye quilts (razai)", "Need quilts in bulk?", "रजाई अधिक मात्रा में चाहिए?"];
const BEDSHEET = [/Check pattern bedsheet|चेक डिज़ाइन की बेडशीट/, "Mujhe bulk order ke liye bedsheets", "Need bedsheets in bulk?", "बेडशीट अधिक मात्रा में चाहिए?"];
const COMFORTER = [/both sides|दोनों साइड/, "bulk order ke liye comforters", "Need comforters in bulk?", "कंफर्टर अधिक मात्रा में चाहिए?"];
const look = (path, cat) => (path.endsWith("quilts-razai") ? QUILT : { blankets: DONATION, bedsheets: BEDSHEET, comforters: COMFORTER }[cat.slug]);

const PAGES = [
  ["/category/blankets/double-bed-size", BLANKETS, "Blankets - Double Bed Size", "कंबल - डबल बेड साइज़", "bulk_blanket_double_bed_size"],
  ["/category/blankets/quilts-razai", BLANKETS, "Blankets - Quilts (Razai)", "कंबल - रजाई", "bulk_blanket_quilts_razai"],
  ["/category/bedsheets", BEDSHEETS, "Bedsheets", "बेडशीट", "bulk_bedsheet_main"],
  ["/category/bedsheets/floral-bedsheets", BEDSHEETS, "Bedsheets - Floral Bedsheets", "बेडशीट - फ्लोरल बेडशीट", "bulk_bedsheet_floral_bedsheets"],
  ["/category/bedsheets/winter-flannel-bedsheets", BEDSHEETS, "Bedsheets - Winter Flannel Bedsheets", "बेडशीट - विंटर फ्लैनल बेडशीट", "bulk_bedsheet_winter_flannel_bedsheets"],
  ["/category/comforters/tulip", COMFORTERS, "Comforters - Tulip", "कंफर्टर - ट्यूलिप", "bulk_comforter_tulip"],
  ["/category/blankets", BLANKETS, "Blankets", "कंबल", "bulk_blanket_category"],
  ["/category/comforters/double-bed-size", COMFORTERS, "Comforters - Double Bed Size", "कंफर्टर - डबल बेड साइज़", "bulk_comforter_double_bed"],
  ["/category/comforters/single-bed-size", COMFORTERS, "Comforters - Single Bed Size", "कंफर्टर - सिंगल बेड साइज़", "bulk_comforter_single_bed"],
  ["/category/comforters/90-x-72-inches", COMFORTERS, "Comforters - 90 x 72 Inches", "कंफर्टर - 90 x 72 इंच", "bulk_comforter_90x72"],
  ["/category/comforters/90-x-50-inches", COMFORTERS, "Comforters - 90 x 50 Inches", "कंफर्टर - 90 x 50 इंच", "bulk_comforter_90x50"],
];
for (const [path, cat, name, nameHi, source] of PAGES)
  for (const lang of ["en", "hi"])
    test(`BC-E1 ${path} (${lang}): card, own message and GA source, one H1, own canonical`, async ({ page }) => {
      await setup(page, { cat, lang });
      const full = lang === "hi" ? `/hi${path}` : path;
      await page.goto(full);
      const card = page.getByTestId("bulk-enquiry");
      const [photo, purpose, heading, headingHi] = look(path, cat);
      await expectCard(page, card, photo);
      await expect(card).toContainText(lang === "hi" ? headingHi : heading);
      const text = await textOf(card);
      expect(text).toContain(purpose);
      expect(text).toContain(`Collection: *${lang === "hi" ? nameHi : name}*`);
      expect(text).toContain(`Collection link: ${SITE}${full}\n`);
      expect(await clickSource(page, card)).toEqual([source]);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator('link[rel="canonical"]').last()).toHaveAttribute("href", `${SITE}${full}`);
    });

for (const lang of ["en", "hi"])
  test(`BC-E2 comforter product page (${lang}): the usual bulk box, no photo`, async ({ page }) => {
    await setup(page, { lang });
    await page.goto(`${lang === "hi" ? "/hi" : ""}/product/p1/blue-item`);
    const box = page.getByTestId("bulk-enquiry");
    await expect(box).toContainText(lang === "hi" ? "कंफर्टर अधिक मात्रा में चाहिए?" : "Need comforters in bulk?", { timeout: 60_000 });
    await expect(box).toContainText(lang === "hi" ? "बल्क ऑर्डर में अलग-अलग रंग" : "Bulk orders may be available in assorted colours");
    await expect(box.locator("img")).toHaveCount(0);
    const text = await textOf(box);
    expect(text).toContain("bulk order ke liye comforters");
    expect(text).toContain(`Product: *${lang === "hi" ? "नीला आइटम" : "Blue Item"}*`);
    expect(text).not.toContain("561");
    expect(await clickSource(page, box)).toEqual(["bulk_comforter_product"]);
    expect(await noSideScroll(page)).toBe(true);
  });

for (const lang of ["en", "hi"])
  test(`BC-E3 /gifting (${lang}): card with the same WhatsApp message as before`, async ({ page }) => {
    await setup(page, { lang });
    await page.goto("/gifting");
    const card = page.getByTestId("bulk-gifting");
    await expect(card).toContainText(lang === "hi" ? "बल्क में चाहिए?" : "Want it in bulk?", { timeout: 60_000 });
    await expectCard(page, card, /gift pack|गिफ्ट पैक/);
    expect(await card.getByRole("link").getAttribute("href")).toContain(`https://wa.me/91${PHONE}?text=`);
    expect(await textOf(card)).toBe("Hi, I'd like to enquire about a bulk/corporate gifting order from Mittal Collections.");
    expect(await clickSource(page, card)).toEqual(["bulk_gifting_page"]);
  });

for (const [path, cat] of [["/category/towels", TOWELS], ["/category/towels/bath-towels", TOWELS], ["/product/p1/blue-item", BLANKETS]])
  test(`BC-E4 no bulk box: ${path} in ${cat.slug}`, async ({ page }) => {
    await setup(page, { cat });
    await page.goto(path);
    await expect(page.getByText("Blue Item").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("bulk-enquiry")).toHaveCount(0);
  });

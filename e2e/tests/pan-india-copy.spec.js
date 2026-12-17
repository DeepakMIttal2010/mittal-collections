import { test, expect } from "@playwright/test";

// PAN-India copy (2026-12-17, owner-approved wording): a visitor outside Ghaziabad is invited to BROWSE
// from anywhere in India; delivery stays UP-only and the copy says so. Only the strip's non-Ghaziabad
// branch, the footer, the Why Choose Us card, the FAQ and the homepage meta changed.
//
// The strip must not change size after its first paint (CLS): it is 1-2 lines depending on the width and
// language, and must be the same height from the first paint on. All API calls are mocked and every
// non-GET is aborted. The visitor is made a non-Ghaziabad one through the location API (Jaipur).

test.setTimeout(120_000);

const EN_MOBILE = "Browse anywhere · Delivery in UP";
const HI_MOBILE = "भारत में कहीं से भी देखें · डिलीवरी: UP";
const EN_FULL_HEAD = "Browse our collection from anywhere in India";
const EN_FULL_TAIL = "— delivery currently to eligible Uttar Pradesh PIN codes.";
const HI_FULL_HEAD = "भारत में कहीं से भी हमारा कलेक्शन देखें";
const HI_FULL_TAIL = "— फिलहाल डिलीवरी उत्तर प्रदेश के योग्य PIN codes पर उपलब्ध है।";
const OUTSIDE_UP_EN = "Outside Uttar Pradesh? Check your PIN code on any product page and ask us on WhatsApp. A WhatsApp enquiry does not confirm delivery.";
const OUTSIDE_UP_HI = "उत्तर प्रदेश से बाहर हैं? किसी भी प्रोडक्ट पेज पर अपना PIN code जाँचें और WhatsApp पर हमसे पूछें। WhatsApp पर पूछताछ करने से डिलीवरी की पुष्टि नहीं होती।";
const META_EN = "Explore bedsheets, comforters, blankets and curtains online at Mittal Collections. 7-day returns on eligible products. Delivery to eligible Uttar Pradesh PIN codes; 24-hour delivery in selected Ghaziabad PIN codes.";
const META_HI = "Mittal Collections पर बेडशीट, कम्फर्टर, कंबल और पर्दों का कलेक्शन देखें। योग्य प्रोडक्ट्स पर 7 दिनों के भीतर रिटर्न। उत्तर प्रदेश के योग्य PIN codes पर डिलीवरी; गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी।";

const STRIP = "[class*='from-orange-600']";
const VIEWPORTS = [
  { width: 360, height: 780, mobile: true },
  { width: 375, height: 812, mobile: true },
  { width: 390, height: 844, mobile: true },
  { width: 1280, height: 800, mobile: false },
];

async function setup(page, { city = "Jaipur", lang = "en" } = {}) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    if (!url.pathname.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    if (url.pathname === "/api/analytics/my-location") return route.fulfill({ json: { success: true, location: city ? { city } : null } });
    if (url.pathname === "/api/settings") return route.fulfill({ json: { success: true, settings: { freeShippingThreshold: 499, codCharge: 50, deliveryFee: 0, shippingTiers: [], bundleRules: [] } } });
    if (url.pathname === "/api/rewards/public") return route.fulfill({ json: { success: true, loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 10, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } } });
    return route.fulfill({ json: { success: true, products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], sections: [], priceRanges: [] } });
  });
  await page.addInitScript(({ lang, cache }) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    if (cache !== null) localStorage.setItem("mc_is_ghaziabad_cache", cache);
    window.__stripHeights = [];
    const grab = () => {
      const el = document.querySelector("[class*='from-orange-600']");
      if (el && el.textContent.trim()) window.__stripHeights.push(Math.round(el.getBoundingClientRect().height));
    };
    new MutationObserver(grab).observe(document, { childList: true, subtree: true, characterData: true });
    addEventListener("load", () => setTimeout(grab, 2500));
  }, { lang, cache: city === "Jaipur" ? "false" : null });
}

const visibleText = (page, selector) =>
  page.evaluate((sel) => {
    // innerText respects display:none, so it is what a visitor actually sees.
    const el = document.querySelector(sel);
    return el ? el.innerText.replace(/\s+/g, " ").trim() : "";
  }, selector);

for (const vp of VIEWPORTS) {
  for (const [lang, path] of [["en", "/"], ["hi", "/hi"]]) {
    test(`P1 strip, ${lang.toUpperCase()} at ${vp.width}px: ${vp.mobile ? "short text with the UP limit" : "full sentence"}; same height from first paint`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await setup(page, { lang });
      await page.goto(path);
      await expect(page.locator(STRIP)).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(3000);
      const text = await visibleText(page, STRIP);
      if (vp.mobile) {
        expect(text).toContain(lang === "en" ? EN_MOBILE : HI_MOBILE);
        expect(text).not.toContain(lang === "en" ? EN_FULL_HEAD : HI_FULL_HEAD);
      } else {
        expect(text).toContain(lang === "en" ? EN_FULL_HEAD : HI_FULL_HEAD);
        expect(text).toContain(lang === "en" ? EN_FULL_TAIL : HI_FULL_TAIL);
      }
      expect(text).not.toMatch(/Delivery in Uttar Pradesh|उत्तर प्रदेश में डिलीवरी/);
      const heights = await page.evaluate(() => window.__stripHeights);
      console.log(`strip ${lang} ${vp.width}px heights: ${[...new Set(heights)].join(",")}`);
      expect(new Set(heights).size, `strip height changed after first paint: ${heights}`).toBe(1);
      // The old strip was one line (36px on a phone, 41px on desktop); a taller one pushes the page down.
      expect(heights[0], `strip is taller than before: ${heights[0]}px`).toBeLessThanOrEqual(vp.mobile ? 40 : 45);
    });
  }
}

test("P1 strip: a Ghaziabad visitor still gets the FAST DELIVERY strip (unchanged)", async ({ page }) => {
  await setup(page, { city: "Ghaziabad" });
  await page.goto("/");
  await expect(page.locator(STRIP)).toBeVisible({ timeout: 60_000 });
  expect(await visibleText(page, STRIP)).toContain("FAST DELIVERY within 24 Hours");
});

for (const [lang, path, heading, outside] of [
  ["en", "/", "Browse from Anywhere in India", OUTSIDE_UP_EN],
  ["hi", "/hi", "भारत में कहीं से भी कलेक्शन देखें", OUTSIDE_UP_HI],
]) {
  test(`P2 footer + P3 card (${lang.toUpperCase()}): browse headings, the "Outside UP?" line, no old UP heading`, async ({ page }) => {
    await setup(page, { lang });
    await page.goto(path);
    const footer = page.locator("footer");
    await footer.scrollIntoViewIfNeeded();
    await expect(footer.getByText(heading, { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(footer.getByText(outside, { exact: false })).toBeVisible();
    await expect(page.getByText(/^(Delivery in Uttar Pradesh|उत्तर प्रदेश में डिलीवरी)$/)).toHaveCount(0);
    // the Why Choose Us card (lazy-mounted when scrolled to)
    const card = page.getByRole("heading", { name: heading, exact: true });
    await card.first().scrollIntoViewIfNeeded();
    await expect(card.first()).toBeVisible({ timeout: 60_000 });
  });
}

test("P4 FAQ (EN): the new 'outside UP' question opens with its answer; the delivery answer has the WhatsApp line", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  const question = page.getByRole("button", { name: "Do you deliver outside Uttar Pradesh?" });
  await question.scrollIntoViewIfNeeded();
  await question.click();
  await expect(page.getByText("Not yet. Orders are currently accepted only for eligible Uttar Pradesh PIN codes. You can browse our collection from anywhere in India.")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "How long does delivery take?" }).click();
  await expect(page.getByText(OUTSIDE_UP_EN, { exact: false }).first()).toBeVisible();
});

test("P4 FAQ (HI): the new question and answer", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/hi");
  const question = page.getByRole("button", { name: "क्या आप उत्तर प्रदेश के बाहर डिलीवरी करते हैं?" });
  await question.scrollIntoViewIfNeeded();
  await question.click();
  await expect(page.getByText("अभी नहीं। फिलहाल केवल उत्तर प्रदेश के योग्य PIN codes पर ही ऑर्डर स्वीकार किए जाते हैं।", { exact: false })).toBeVisible({ timeout: 60_000 });
});

test("P4 FAQ JSON-LD in the page includes the new question", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await expect.poll(async () =>
    page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent).join("\n")),
  { timeout: 60_000 }).toContain("Do you deliver outside Uttar Pradesh?");
});

for (const [lang, path, meta] of [["en", "/", META_EN], ["hi", "/hi", META_HI]]) {
  test(`P5 homepage meta description (${lang.toUpperCase()})`, async ({ page }) => {
    await setup(page, { lang });
    await page.goto(path);
    await expect.poll(() => page.evaluate(() => document.querySelector('meta[name="description"]')?.content), { timeout: 60_000 }).toBe(meta);
  });
}

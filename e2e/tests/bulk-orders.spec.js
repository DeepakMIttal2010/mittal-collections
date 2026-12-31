import { test, expect } from "@playwright/test";

// Bulk Orders page and its links in the desktop menu, mobile menu and footer (2026-12-31). All API calls
// are mocked and every non-GET is aborted; WhatsApp links are only read, never opened.
test.setTimeout(120_000);

const PHONE = "9876543210";
const cat = (slug, name, nameHi) => ({ _id: slug, slug, name, nameHi, image: `https://res.cloudinary.com/demo/image/upload/${slug}.jpg`, isActive: true });
const CATEGORIES = [cat("bedsheets", "Bedsheets", "बेडशीट"), cat("blankets", "Blankets", "कंबल"), cat("comforters", "Comforters", "कंफर्टर"), cat("towels", "Towels", "टॉवल")];

async function setup(page, { phone = PHONE, lang = "en" } = {}) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (!url.pathname.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (url.pathname === "/api/settings") return json({ settings: { freeShippingThreshold: 499, deliveryFee: 0, codCharge: 50, shippingTiers: [], bundleRules: [], phone } });
    return json({ products: [], categories: CATEGORIES, subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [], links: [], coupon: null });
  });
  await page.addInitScript((lang) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.__ga = [];
    window.gtag = (...args) => window.__ga.push(args);
  }, lang);
}
const bulkEvents = (page) => page.evaluate(() => window.__ga.filter((a) => a[0] === "event" && a[1].startsWith("bulk_")).map((a) => [a[1], a[2]]));
const clickNoOpen = (link) => link.evaluate((a) => { a.addEventListener("click", (e) => e.preventDefault()); a.click(); });
const h1 = (page) => page.getByRole("heading", { level: 1 });
const isMobile = (page) => page.viewportSize().width < 768;

for (const [lang, path, name, button] of [
  ["en", "/bulk-orders", "Bulk Orders", "Ask about blankets"],
  ["hi", "/hi/bulk-orders", "बल्क ऑर्डर", "कंबल के लिए पूछें"],
])
  test(`BO-E1 ${path}: four categories, own message and GA event for each button`, async ({ page }) => {
    await setup(page, { lang });
    await page.goto(path);
    await expect(h1(page)).toHaveText(name, { timeout: 60_000 });
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.getByRole("link", { name: button })).toBeVisible();
    for (const [key, message] of [["blanket", "Blankets"], ["bedsheet", "Bedsheets"], ["comforter", "Comforters"], ["other", "Other home furnishing"]]) {
      const link = page.getByTestId(`bulk-${key}`).locator('a[href^="https://wa.me/"]');
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("rel", /noopener/);
      expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
      const href = new URL(await link.getAttribute("href"));
      expect(href.pathname).toBe(`/91${PHONE}`);
      const text = href.searchParams.get("text");
      for (const x of [`Category: *${message}*`, "Quantity", "City / PIN code", "Purpose (Donation / Gifting / Business / Other)", "Naam (optional)"]) expect(text).toContain(x);
      await clickNoOpen(link);
    }
    expect(await bulkEvents(page)).toEqual(["blanket", "bedsheet", "comforter", "other"].map((k) => [`bulk_page_${k}_click`, { language: lang }]));
    const prefix = lang === "hi" ? "/hi" : "";
    for (const [key, slugs] of [["blanket", ["blankets"]], ["bedsheet", ["bedsheets/book-fold-packaging"]], ["comforter", ["comforters"]], ["other", ["towels", "curtains", "cushion-covers"]]]) {
      const hrefs = await page.getByTestId(`bulk-${key}`).locator('a[href*="/category/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")));
      expect(hrefs).toEqual(slugs.map((s) => `${prefix}/category/${s}`));
    }
    await expect(page.locator('link[rel="canonical"]').last()).toHaveAttribute("href", `https://www.mittalcollections.com${path}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

test("BO-E2 a Hindi URL opens in Hindi even when English was saved", async ({ page }) => {
  await setup(page, { lang: "en" });
  await page.goto("/hi/bulk-orders");
  await expect(h1(page)).toHaveText("बल्क ऑर्डर", { timeout: 60_000 });
  await expect(page).toHaveURL(/\/hi\/bulk-orders$/);
});

test("BO-E3 no shop number: Contact us instead of a broken WhatsApp link", async ({ page }) => {
  await setup(page, { phone: "" });
  await page.goto("/bulk-orders");
  await expect(page.getByTestId("bulk-blanket").getByRole("link", { name: "Contact us" })).toHaveAttribute("href", "/contact", { timeout: 60_000 });
  await expect(page.locator('main a[href^="https://wa.me/"], [data-testid^="bulk-"] a[href^="https://wa.me/"]')).toHaveCount(0);
});

for (const [lang, start, name, target] of [["en", "/contact", "Bulk Orders", "/bulk-orders"], ["hi", "/hi/new-arrivals", "बल्क ऑर्डर", "/hi/bulk-orders"]]) {
  test(`BO-E4 menu link (${lang}) opens the page and counts its own place`, async ({ page }) => {
    await setup(page, { lang });
    await page.goto(start);
    await expect(page.locator("footer")).toBeVisible({ timeout: 60_000 });
    if (isMobile(page)) {
      await page.getByRole("button", { name: lang === "hi" ? "श्रेणियां" : "Categories" }).click();
      const drawer = page.locator("div.fixed", { has: page.getByRole("heading", { name: lang === "hi" ? "मेनू" : "Menu", exact: true }) });
      const names = await drawer.getByRole("link").allTextContents();
      expect(names.slice(0, 2).map((x) => x.trim())).toEqual([lang === "hi" ? "होम" : "Home", name]);
      await drawer.getByRole("link", { name }).click();
    } else {
      await page.setViewportSize({ width: 1366, height: 768 });
      const nav = page.locator("nav").filter({ has: page.locator('a[href="/gifting"]') }).first();
      const hrefs = await nav.getByRole("link").evaluateAll((a) => a.map((x) => x.getAttribute("href")));
      expect(hrefs[hrefs.indexOf("/gifting") + 1]).toBe(target);
      const row = nav.locator(".overflow-x-auto");
      expect(await row.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      await nav.getByRole("link", { name }).click();
    }
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    await expect(h1(page)).toHaveText(name);
    expect(await bulkEvents(page)).toEqual([[isMobile(page) ? "bulk_menu_mobile_click" : "bulk_menu_desktop_click", { language: lang }]]);
  });

  test(`BO-E5 footer link (${lang}) sits after For Businesses and counts its own place`, async ({ page }) => {
    await setup(page, { lang });
    await page.goto(start);
    const link = page.locator("footer").getByRole("link", { name });
    await expect(link).toHaveAttribute("href", target, { timeout: 60_000 });
    const hrefs = await page.locator("footer a").evaluateAll((a) => a.map((x) => x.getAttribute("href")));
    expect(hrefs[hrefs.indexOf("/business") + 1]).toBe(target);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    expect(await bulkEvents(page)).toEqual([["bulk_footer_click", { language: lang }]]);
  });
}

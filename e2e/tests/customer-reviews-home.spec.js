import { test, expect } from "@playwright/test";

// Customer reviews in the homepage section "Customer Reviews". The API is
// mocked and every write is aborted.

test.setTimeout(90_000);

const TESTIMONIAL = { _id: "t1", name: "Ravi", city: "Noida", rating: 5, review: "Good shop" };
const LONG = "Soft and warm. ".repeat(40).trim();
const REVIEWS = [
  { name: "Asha G.", location: "Ghaziabad", rating: 3, text: "Colour is a little light" },
  { name: "", location: "", rating: 5, text: LONG },
];

async function open(page, { reviews = REVIEWS, lang = "en" } = {}) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (!url.pathname.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    if (url.pathname === "/api/customer-reviews/public") return reviews === "down" ? route.abort() : route.fulfill({ json: { success: true, reviews } });
    if (url.pathname === "/api/testimonials") return route.fulfill({ json: { success: true, testimonials: [TESTIMONIAL] } });
    return route.fulfill({ json: { success: false } });
  });
  await page.addInitScript((l) => {
    localStorage.setItem("language", l);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
  }, lang);
  await page.goto(lang === "hi" ? "/hi" : "/");
  const section = page.locator("section", { has: page.locator(".testimonial-marquee") });
  // Sections further down load only when they come near the screen, so scroll
  // down in steps like a visitor, and start again from the top if needed.
  await expect(async () => {
    await page.evaluate(() => {
      const atEnd = window.scrollY + window.innerHeight >= document.body.scrollHeight - 5;
      window.scrollTo(0, atEnd ? 0 : window.scrollY + window.innerHeight * 0.8);
    });
    await expect(section).toBeVisible({ timeout: 300 });
  }).toPass({ timeout: 60_000, intervals: [100] });
  return section;
}

test("shows approved customer reviews first, then the testimonials", async ({ page }) => {
  const section = await open(page);
  const cards = section.locator(".testimonial-card");
  await expect(cards).toHaveCount(6); // three, twice for the endless scroll
  await expect(cards.nth(0)).toContainText("Colour is a little light");
  await expect(cards.nth(0)).toContainText("Asha G.");
  await expect(cards.nth(0)).toContainText("Ghaziabad");
  await expect(cards.nth(0).locator(".text-amber-500 svg")).toHaveCount(3);
  await expect(cards.nth(1).getByRole("heading", { name: "Customer", exact: true })).toBeVisible();
  await expect(cards.nth(2)).toContainText("Ravi");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // No star ratings of our own shop for search engines.
  expect(await page.locator('script[type="application/ld+json"]').allTextContents()).not.toContainEqual(expect.stringContaining("Colour is a little light"));
});

test("a long review starts shortened and can be opened and closed", async ({ page }) => {
  const card = (await open(page)).locator(".testimonial-card").nth(1);
  const height = async () => (await card.locator("p").boundingBox()).height;
  const short = await height();
  // The row keeps moving, so click through the page instead of by position.
  await card.getByRole("button", { name: "Read more" }).evaluate((b) => b.click());
  await expect(card.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  expect(await height()).toBeGreaterThan(short * 1.5);
  await card.getByRole("button", { name: "Show less" }).evaluate((b) => b.click());
  expect(await height()).toBe(short);
});

for (const [name, reviews] of [["there are no customer reviews", []], ["customer reviews cannot be loaded", "down"]])
  test(`the testimonials still show when ${name}`, async ({ page }) => {
    const section = await open(page, { reviews, lang: "hi" });
    await expect(section.getByRole("heading", { name: "ग्राहकों की राय" })).toBeVisible();
    await expect(section.locator(".testimonial-card")).toHaveCount(2);
  });

import { test, expect } from "@playwright/test";

// MCBP Phase 1: Business section (enquiry collection only). API fully
// mocked in the browser; every request other than the enquiry POST (which is
// fulfilled with a fake success) is aborted if it is not a GET, so nothing
// reaches a real server or database.

const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };

const ENQUIRIES = [
  { _id: "665f0000000000000000e001", referenceNo: "MCBP-2612-ABCD2", name: "Asha Verma", businessName: "Asha Crafts", city: "Jaipur", state: "Rajasthan", enquiryType: "SELLER", status: "New", createdAt: "2026-12-18T06:00:00.000Z", notificationStatus: "sent", possibleDuplicate: false },
  { _id: "665f0000000000000000e002", referenceNo: "MCBP-2612-WXYZ3", name: "Bilal Khan", businessName: "Khan Footwear", city: "Agra", state: "Uttar Pradesh", enquiryType: "WEBSITE", status: "Contacted", createdAt: "2026-12-17T06:00:00.000Z", notificationStatus: "failed", possibleDuplicate: true },
];

async function mockApi(page, { posts = [], listCalls = [] } = {}) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (!isApi) return route.continue();
    if (req.method() === "POST" && url.pathname === "/api/business-enquiries") {
      posts.push(req.postDataJSON());
      return route.fulfill({ status: 201, json: { success: true, referenceNo: "MCBP-2612-TEST7" } });
    }
    if (req.method() !== "GET") return route.abort();
    if (url.pathname === "/api/settings") return route.fulfill({ json: { success: true, settings: { phone: "+91-9999999999" } } });
    if (url.pathname === "/api/business-enquiries/admin") {
      listCalls.push(url);
      return route.fulfill({ json: { success: true, enquiries: ENQUIRIES, total: 2, page: 1, pages: 1 } });
    }
    if (url.pathname.startsWith("/api/business-enquiries/admin/")) {
      return route.fulfill({
        json: {
          success: true,
          enquiry: {
            ...ENQUIRIES[1], mobile: "9822222222", email: "bilal@example.invalid", description: "Footwear shop in Agra",
            businessCategory: "Footwear", details: { hasWebsite: "no" }, internalNotes: [], lang: "en",
            consent: { accepted: true, at: "2026-12-17T06:00:00.000Z", noticeVersion: "2026-12-v1" },
            notification: { status: "failed", errorType: "Error" },
            possibleDuplicateOf: "665f0000000000000000e001",
            statusHistory: [{ from: null, to: "New", byName: "system", at: "2026-12-17T06:00:00.000Z" }],
          },
        },
      });
    }
    if (url.pathname === "/api/categories") return route.fulfill({ json: { success: true, categories: [] } });
    // The cart drawer (mounted on every page) reads this on first interaction.
    if (url.pathname === "/api/rewards/public") {
      return route.fulfill({ json: { success: true, loyalty: { earnRate: 20 }, referral: {} } });
    }
    return route.fulfill({ json: { success: false } });
  });
}

const fillValid = async (page) => {
  await page.getByLabel("Full name").fill("Ravi Kumar");
  await page.getByLabel("Mobile number").fill("9876543210");
  await page.getByLabel("Business name").fill("Kumar Textiles");
  await page.getByLabel("City").fill("Meerut");
  await page.getByLabel("State").selectOption("Uttar Pradesh");
  await page.getByLabel("Business category").selectOption("Home Furnishing & Decor");
  await page.getByLabel("Tell us about your business").fill("We sell bedsheets locally.");
  await page.getByRole("checkbox").check();
};

test.describe("Business section pages", () => {
  test("landing page: headline, two options, honest seller notice, no horizontal overflow", async ({ page }) => {
    await mockApi(page);
    await page.goto("/business");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Take Your Business Online!");
    await expect(page.getByRole("link", { name: "Get Website Development Quote" })).toHaveAttribute("href", "/business/website-development");
    await expect(page.getByRole("link", { name: "Become a Seller / Submit Interest" })).toHaveAttribute("href", "/business/sell-with-us");
    await expect(page.getByText(/marketplace is not open yet/i)).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/guarantee/i);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("landing page in Hindi", async ({ page }) => {
    await mockApi(page);
    await page.addInitScript(() => localStorage.setItem("language", "hi"));
    await page.goto("/business");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("अपने बिज़नेस को ऑनलाइन ले जाएं!");
    await expect(page.getByText("अपना बिज़नेस ऑनलाइन शुरू करना चाहते हैं? Mittal Collections आपकी मदद कर सकता है।")).toBeVisible();
  });

  for (const [path, title] of [
    ["/business", "Take Your Business Online | Mittal Collections"],
    ["/business/website-development", "E-Commerce Website Development India | Mittal Collections"],
    ["/business/sell-with-us", "Sell Products Online - Seller Interest | Mittal Collections"],
    ["/business/how-it-works", "How It Works - Online Business Solutions | Mittal Collections"],
    ["/business/contact", "Business Enquiry - Online Store Help | Mittal Collections"],
  ]) {
    test(`SEO tags on ${path}`, async ({ page }) => {
      await mockApi(page);
      await page.goto(path);
      await expect(page).toHaveTitle(title);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://www.mittalcollections.com${path}`);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /.{60,}/);
      await expect(page.locator('meta[property="og:title"]')).toHaveCount(1);
      expect(await page.locator('script[type="application/ld+json"]').count()).toBeGreaterThan(0);
    });
  }

  test("footer links to the business section", async ({ page }) => {
    await mockApi(page);
    await page.goto("/about");
    await expect(page.locator('footer a[href="/business"]')).toHaveCount(1);
  });
});

test.describe("Enquiry form", () => {
  test("shows validation messages and sends nothing when the form is empty", async ({ page }) => {
    const posts = [];
    await mockApi(page, { posts });
    await page.goto("/business/website-development");
    await page.getByRole("button", { name: "Get a Quote" }).click();
    await expect(page.getByText("Please enter your name")).toBeVisible();
    await expect(page.getByText("Enter a valid 10-digit mobile number")).toBeVisible();
    await expect(page.getByText("Please accept the privacy notice to continue")).toBeVisible();
    expect(posts).toHaveLength(0);
  });

  test("website enquiry submits once with consent, honeypot empty, request id, and shows the reference + WhatsApp", async ({ page }) => {
    const posts = [];
    await mockApi(page, { posts });
    await page.goto("/business/website-development");
    await fillValid(page);
    await page.waitForTimeout(3100); // minimum fill time the server enforces
    await page.getByRole("button", { name: "Get a Quote" }).click();
    await expect(page.getByText("MCBP-2612-TEST7")).toBeVisible();
    await expect(page.getByRole("status").getByRole("link", { name: "Chat with us on WhatsApp" })).toHaveAttribute("href", /wa\.me\/919999999999\?text=.*MCBP-2612-TEST7/);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ enquiryType: "WEBSITE", consent: true, website: "", mobile: "9876543210", state: "Uttar Pradesh" });
    expect(posts[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(Date.now() - posts[0].startedAt).toBeGreaterThan(3000);
  });

  test("seller page is honest that the marketplace is not open, and its success message repeats it", async ({ page }) => {
    await mockApi(page);
    await page.goto("/business/sell-with-us");
    await expect(page.getByRole("note")).toContainText("marketplace is not open yet");
    await fillValid(page);
    await page.getByRole("button", { name: "Submit Interest" }).click();
    await expect(page.getByRole("status")).toContainText("marketplace is not open yet");
  });

  test("the generic contact page lets the visitor choose the enquiry type", async ({ page }) => {
    await mockApi(page);
    await page.goto("/business/contact");
    await page.getByLabel("What do you need?").selectOption("SELLER");
    await expect(page.getByText("About your products (optional)")).toBeVisible();
    await page.getByLabel("What do you need?").selectOption("WEBSITE");
    await expect(page.getByText("About your website (optional)")).toBeVisible();
  });

  test("form is usable at 375px without horizontal scrolling", async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto("/business/contact");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole("button", { name: /Get a Quote|Submit Interest/ })).toBeVisible();
  });
});

test.describe("Admin Business Enquiries", () => {
  const asAdmin = async (context) =>
    context.addInitScript(({ user }) => {
      localStorage.setItem("adminToken", "e2e-fake-token");
      localStorage.setItem("adminUser", JSON.stringify(user));
      localStorage.setItem("token", "e2e-fake-token");
      localStorage.setItem("user", JSON.stringify(user));
    }, { user: FULL_ADMIN });

  test("lists enquiries without contact details, flags duplicates/failed alerts, filters via the API, and opens a detail", async ({ page, context }) => {
    const listCalls = [];
    await asAdmin(context);
    await mockApi(page, { listCalls });
    await page.goto("/admin/business-enquiries");
    await expect(page.getByRole("heading", { name: "Business Enquiries" })).toBeVisible();
    await expect(page.getByText("Asha Verma")).toBeVisible();
    await expect(page.locator("table")).not.toContainText("9822222222");
    await expect(page.locator('[title="Same mobile enquired earlier"]')).toHaveCount(1);

    await page.getByLabel("Status").selectOption("Contacted");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect.poll(() => listCalls.some((u) => u.searchParams.get("status") === "Contacted")).toBe(true);

    await page.getByRole("button", { name: "MCBP-2612-WXYZ3" }).click();
    await expect(page.getByText("9822222222")).toBeVisible();
    await expect(page.getByText(/same mobile number sent an enquiry earlier/i)).toBeVisible();
    await expect(page.getByText(/Owner alert email: failed/)).toBeVisible();
  });
});

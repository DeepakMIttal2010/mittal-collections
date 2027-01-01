import { test, expect } from "@playwright/test";

// The short customer feedback form (/review, /hi/review) and its privacy
// notice. The API is mocked in the browser and every other write is aborted,
// so nothing reaches a server. Tests of the closed form put a draft version or
// a gap into the page only.

const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const NOTICE = "/policies/review-privacy-notice";

async function setup(page, { finalWording = true, gap = false, open = true, reply } = {}) {
  const state = { posts: [], statusCalls: 0, trackers: [], visits: 0, open };
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (/google-analytics|googletagmanager|facebook/.test(url.hostname)) {
      state.trackers.push(req.url());
      return route.abort();
    }
    if ((!finalWording || gap) && url.pathname === "/src/config/customerFeedback.js") {
      const response = await route.fetch();
      let body = await response.text();
      if (!finalWording) {
        expect(body).toContain('FEEDBACK_WORDING_VERSION = "2027-01-v2"');
        body = body.replace('FEEDBACK_WORDING_VERSION = "2027-01-v2"', 'FEEDBACK_WORDING_VERSION = "2027-01-draft"');
      }
      if (gap) {
        expect(body).toContain("(sole proprietor: Geetika Mittal)");
        body = body.replace("(sole proprietor: Geetika Mittal)", "(sole proprietor: [to be confirmed])");
      }
      return route.fulfill({ response, body });
    }
    if (!url.pathname.startsWith("/api/") || DEV_PORTS.has(url.port)) return route.continue();
    if (url.pathname.includes("/visit")) state.visits += 1;
    if (url.pathname === "/api/customer-reviews/form") {
      state.statusCalls += 1;
      return state.open === "down" ? route.abort() : route.fulfill({ json: { success: true, open: state.open } });
    }
    if (url.pathname === "/api/customer-reviews" && req.method() === "POST") {
      state.posts.push(req.postDataJSON());
      const { status = 201, json = { success: true, reviewNo: "CR-ABCD2345" } } = (reply && reply(state.posts.length)) || {};
      return route.fulfill({ status, json });
    }
    if (req.method() !== "GET") return route.abort();
    if (url.pathname === "/api/settings") return route.fulfill({ json: { success: true, settings: { phone: "+91-9999999999" } } });
    if (url.pathname.startsWith("/api/wishlist")) return route.fulfill({ json: { success: true, wishlist: [] } });
    if (url.pathname === "/api/categories") return route.fulfill({ json: { success: true, categories: [] } });
    if (url.pathname === "/api/rewards/public") return route.fulfill({ json: { success: true, loyalty: { earnRate: 20 }, referral: {} } });
    return route.fulfill({ json: { success: false } });
  });
  return state;
}

const noOverflow = async (page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

const fill = async (page) => {
  await page.getByText("Comforter / Blanket").click();
  await page.locator("label", { hasText: "4 stars" }).click();
  await page.getByLabel("Your feedback").fill("Soft and warm");
  await page.locator("#fb-agree").check();
};
const send = (page) => page.getByRole("button", { name: "Send feedback" }).click();

for (const [name, options] of [
  ["a draft wording, even if the server says open", { finalWording: false }],
  ["a final version but unconfirmed detail left in the notice", { gap: true }],
  ["the server switched off", { open: false }],
]) {
  test(`closed with ${name}: no form, only a message and WhatsApp`, async ({ page }) => {
    const state = await setup(page, options);
    for (const [path, message] of [["/review", /has not started yet/], ["/hi/review", /अभी शुरू नहीं हुआ है/]]) {
      await page.goto(path);
      await expect(page.getByText(message)).toBeVisible();
      await expect(page.locator("main").getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", "https://wa.me/919999999999");
      await expect(page.locator("main form, main textarea, main input")).toHaveCount(0);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await noOverflow(page);
    }
    expect(state.posts).toHaveLength(0);
  });
}

test("if the shop settings cannot be loaded, the page still works and only the WhatsApp button is missing", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await setup(page, { finalWording: false });
  await page.route("**/api/settings", (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/api/settings"));
  await page.goto("/review");
  await failed;
  await expect(page.getByText(/has not started yet/)).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const [name, options] of [["draft", { finalWording: false }], ["incomplete", { gap: true }]]) {
  test(`the ${name} privacy notice is not shown to anybody`, async ({ page }) => {
    await setup(page, options);
    await page.goto(NOTICE);
    await expect(page.getByText("This notice will be available when our feedback form opens.")).toBeVisible();
    await expect(page.getByText(/Grievance Officer|to be confirmed/)).toHaveCount(0);
  });
}

test("starts empty, asks for what is missing, then sends only the simple fields", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/review");
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  for (const id of ["#fb-agree", "#fb-publish"]) await expect(page.locator(id)).not.toBeChecked();
  await expect(page.getByText(/is not published automatically/)).toBeVisible();
  await expect(page.locator('main input[type="radio"]:checked')).toHaveCount(0);
  for (const gone of [/email/i, /order number/i]) await expect(page.locator("main form").getByText(gone)).toHaveCount(0);

  await send(page);
  for (const text of ["Please choose one", "Please choose 1 to 5 stars", "Please write your feedback", "Please tick this box"]) {
    await expect(page.getByText(text)).toBeVisible();
  }
  await expect(page.locator("#fb-about")).toBeFocused();
  expect(state.posts).toHaveLength(0);

  await fill(page);
  await noOverflow(page);
  await send(page);
  await expect(page.getByText("CR-ABCD2345")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Thank you" })).toBeFocused();
  expect(state.posts).toHaveLength(1);
  const { requestId, ...sent } = state.posts[0];
  expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(sent).toEqual({
    website: "", type: "product", topics: ["comforters", "blankets-quilts"], rating: 4, content: "Soft and warm", name: "", location: "", mobile: "",
    wantsReply: false, detailsConsent: true, consentVersion: "2027-01-v2", publishConsent: false, language: "en",
  });
});

test("a wrong mobile number is explained; a right one asks for a reply", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/review");
  await fill(page);
  await page.getByLabel(/Mobile number/).fill("12345");
  await send(page);
  await expect(page.getByText(/valid 10-digit mobile number/)).toBeVisible();
  expect(state.posts).toHaveLength(0);
  await page.getByLabel(/Mobile number/).fill("98765 43210");
  await send(page);
  await expect(page.getByText("CR-ABCD2345")).toBeVisible();
  expect(state.posts[0]).toMatchObject({ mobile: "98765 43210", wantsReply: true });
});

test("permission to publish is sent only when its own box is ticked, and it cannot replace the first one", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/review");
  await fill(page);
  await page.getByLabel(/^City/).fill("Ghaziabad 201012");
  await page.locator("#fb-publish").check();
  await page.locator("#fb-agree").uncheck();
  await send(page);
  await expect(page.getByText("Please tick this box")).toBeVisible();
  await expect(page.getByText("Please write only your city, without numbers")).toBeVisible();
  expect(state.posts).toHaveLength(0);
  await page.locator("#fb-agree").check();
  await page.getByLabel(/^City/).fill("Ghaziabad");
  await noOverflow(page);
  await send(page);
  await expect(page.getByText("CR-ABCD2345")).toBeVisible();
  expect(state.posts[0]).toMatchObject({ publishConsent: true, detailsConsent: true, location: "Ghaziabad" });
});

test("a failed send keeps the text, and trying again uses the same id", async ({ page }) => {
  const state = await setup(page, { reply: (n) => [{ status: 500, json: {} }, { status: 429, json: {} }, { status: 409, json: {} }][n - 1] });
  await page.goto("/review");
  await fill(page);
  for (const text of [/was not sent/, /Too many messages/, /wording has changed/]) {
    await send(page);
    await expect(page.getByRole("alert").filter({ hasText: text })).toBeVisible();
    await expect(page.getByLabel("Your feedback")).toHaveValue("Soft and warm");
  }
  await send(page);
  await expect(page.getByText("CR-ABCD2345")).toBeVisible();
  expect(new Set(state.posts.map((p) => p.requestId)).size).toBe(1);
});

test("can be filled with the keyboard, and the notice opens beside the form in both languages", async ({ page, context }) => {
  await setup(page);
  await page.goto("/review");
  await page.locator("#fb-about").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Bedsheet" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "3 stars" })).toBeChecked();
  await expect(page.locator("main form").getByRole("link", { name: "Review Privacy Notice" })).toHaveAttribute("target", "_blank");

  const notice = await context.newPage();
  await setup(notice);
  await notice.goto(NOTICE);
  await expect(notice.getByRole("heading", { name: "How long we keep it" })).toBeVisible();
  await noOverflow(notice);
  await notice.evaluate(() => localStorage.setItem("language", "hi"));
  await notice.reload();
  await expect(notice.getByRole("heading", { name: "हम इसे कितने समय तक रखते हैं" })).toBeVisible();
});

test("changing the language moves to the other address and keeps what was typed", async ({ page }) => {
  await setup(page);
  await page.goto("/review?src=qr");
  await fill(page);
  await page.getByRole("button", { name: "हिं", exact: true }).click();
  await expect(page).toHaveURL(/\/hi\/review\?src=qr$/);
  await expect(page.getByLabel("अपना फ़ीडबैक लिखें")).toHaveValue("Soft and warm");
  await expect(page.getByRole("radio", { name: "4 स्टार" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "कम्फर्टर / कंबल" })).toBeChecked();
});

test("Hindi page sends Hindi", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/hi/review");
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await page.getByText("बेडशीट", { exact: true }).click();
  await page.locator("label", { hasText: "5 स्टार" }).click();
  await page.getByLabel("अपना फ़ीडबैक लिखें").fill("बहुत अच्छी चादर");
  await page.getByLabel(/^शहर/).fill("गाज़ियाबाद");
  await page.locator("#fb-agree").check();
  await page.locator("#fb-publish").check();
  await noOverflow(page);
  await page.getByRole("button", { name: "फ़ीडबैक भेजें" }).click();
  await expect(page.getByText("CR-ABCD2345")).toBeVisible();
  expect(state.posts[0]).toMatchObject({ language: "hi", content: "बहुत अच्छी चादर", topics: ["bedsheets"], rating: 5, location: "गाज़ियाबाद", publishConsent: true });
});

test("a page that cannot reach the server offers to try again", async ({ page }) => {
  const state = await setup(page, { open: "down" });
  await page.goto("/review");
  await expect(page.getByText("This page could not load.")).toBeVisible();
  state.open = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Send feedback" })).toBeVisible();
});

test("the form makes no visit record and no welcome popup covers it, unlike an ordinary page", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  const state = await setup(page);
  await page.goto("/review");
  await fill(page);
  await send(page);
  await expect(page.getByText("CR-ABCD2345")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); // what opens the popup
  await page.waitForTimeout(1000);
  const popup = page.getByRole("dialog", { name: "Welcome Benefits" });
  await expect(popup).toHaveCount(0);
  expect([state.trackers, state.visits]).toEqual([[], 0]);

  // The same visitor on another page: both happen, so the checks above mean something.
  await page.goto("/about");
  await expect.poll(() => state.visits).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(popup).toBeVisible();
});

import { test, expect } from "@playwright/test";

// Login/Register UX audit 2026-12-04, LR-PR-1 (LR-01, LR-02, LR-07, LR-08, LR-10):
//  - every auth field has the right `autocomplete` (autofill, password managers, email-OTP autofill);
//  - every auth field has an accessible name (aria-label = its placeholder, EN and HI);
//  - inputs are 16px on a phone (iOS Safari zooms the page on focus below 16px);
//  - password fields have a show/hide toggle, one per field, that never submits the form.
// All API calls are mocked. The only POSTs let through are the mocked login / register;
// every other non-GET is aborted. All POSTs are recorded in `posts`.
// Attribute checks only (no request counts): the same spec runs on the dev server (CI) and a build.

test.setTimeout(120_000);

async function setup(page, { lang = "en" } = {}) {
  const posts = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (req.method() !== "GET") {
      posts.push(`${req.method()} ${p}`);
      if (req.method() === "POST" && p === "/api/auth/login") {
        return route.fulfill({ json: { success: true, user: { _id: "u1", name: "Test", email: "t@example.com", role: "user" }, token: "mock-token" } });
      }
      if (req.method() === "POST" && p === "/api/auth/register") {
        return route.fulfill({ json: { success: true, message: "Verification code sent to your email" } });
      }
      return route.abort();
    }
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    return route.fulfill({
      json: { success: true, categories: [], subcategories: [], products: [], banners: [], articles: [], sections: [], settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [], bundleRules: [] } },
    });
  });
  await page.addInitScript((l) => {
    localStorage.setItem("language", l);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.gtag = () => {};
  }, lang);
  return posts;
}

// Only the auth POSTs matter: the app also makes its own background POSTs (analytics, cart/wishlist merge).
const authPosts = (posts) => posts.filter((p) => p.includes("/api/auth/"));

// Native submit events seen by the page since this call. A show/hide toggle must cause none.
const trackSubmits = (page) =>
  page.evaluate(() => {
    window.__submits = 0;
    document.addEventListener("submit", () => { window.__submits++; }, true);
  });
const submits = (page) => page.evaluate(() => window.__submits);

// The form that holds the auth fields (not the header search form).
const authForm = (page) =>
  page.locator("form").filter({ has: page.locator('input[type="email"], input[type="password"], input[name="name"]') }).first();

const PAGES = [
  { name: "login", path: "/login", fields: [["email", "username"], ["password", "current-password"]] },
  {
    name: "register",
    path: "/register",
    fields: [["name", "name"], ["email", "email"], ["mobile", "tel-national"], ["password", "new-password"], ["confirmPassword", "new-password"], ["referralCode", "off"]],
  },
  { name: "forgot-password", path: "/forgot-password", fields: [['input[type="email"]', "email"]], bySelector: true },
  { name: "reset-password", path: "/reset-password/sometoken", fields: [["password-1", "new-password"], ["password-2", "new-password"]], reset: true },
];

const inputsOf = (page, spec) => {
  const form = authForm(page);
  if (spec.reset) return [form.locator('input[type="password"]').nth(0), form.locator('input[type="password"]').nth(1)];
  return spec.fields.map(([key]) => (spec.bySelector ? form.locator(key) : form.locator(`input[name="${key}"]`)));
};

for (const spec of PAGES) {
  test(`LR-E1 ${spec.name}: every field has the right autocomplete`, async ({ page }) => {
    await setup(page);
    await page.goto(spec.path);
    await expect(authForm(page)).toBeVisible({ timeout: 60_000 });
    const inputs = inputsOf(page, spec);
    for (let i = 0; i < inputs.length; i++) {
      await expect(inputs[i], `${spec.name} field ${spec.fields[i][0]}`).toHaveAttribute("autocomplete", spec.fields[i][1]);
    }
  });

  for (const lang of ["en", "hi"]) {
    test(`LR-E2 ${spec.name} (${lang}): every field has an accessible name equal to its placeholder`, async ({ page }) => {
      await setup(page, { lang });
      await page.goto(spec.path);
      await expect(authForm(page)).toBeVisible({ timeout: 60_000 });
      for (const input of inputsOf(page, spec)) {
        const placeholder = await input.getAttribute("placeholder");
        expect(placeholder && placeholder.length).toBeGreaterThan(0);
        await expect(input).toHaveAttribute("aria-label", placeholder);
      }
    });
  }

  test(`LR-E3 ${spec.name}: fields are 16px or larger on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await setup(page);
    await page.goto(spec.path);
    await expect(authForm(page)).toBeVisible({ timeout: 60_000 });
    for (const input of inputsOf(page, spec)) {
      const px = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(px).toBeGreaterThanOrEqual(16);
    }
  });
}

test("LR-E4 login: the show/hide toggle flips the field only, keeps the value and submits nothing", async ({ page }) => {
  const posts = await setup(page);
  await page.goto("/login");
  await trackSubmits(page);
  const form = authForm(page);
  await form.locator('input[name="email"]').fill("t@example.com");
  const password = form.locator('input[name="password"]');
  await password.fill("secret1");
  await expect(password).toHaveAttribute("type", "password");
  const show = page.getByRole("button", { name: "Show password" });
  await expect(show).toHaveAttribute("aria-pressed", "false");
  await expect(show).toHaveAttribute("type", "button");
  await show.click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("secret1");
  const hide = page.getByRole("button", { name: "Hide password" });
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  await hide.click();
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("secret1");
  // The toggle must not submit the form: no submit event, no POST.
  expect(await submits(page)).toBe(0);
  expect(authPosts(posts)).toEqual([]);
});

test("LR-E5 register: the two password toggles are independent", async ({ page }) => {
  const posts = await setup(page);
  await page.goto("/register");
  await trackSubmits(page);
  const form = authForm(page);
  await form.locator('input[name="name"]').fill("Test User");
  await form.locator('input[name="email"]').fill("t@example.com");
  await form.locator('input[name="mobile"]').fill("9876543210");
  const password = form.locator('input[name="password"]');
  const confirm = form.locator('input[name="confirmPassword"]');
  await password.fill("secret1");
  await confirm.fill("secret2");
  const toggles = page.getByRole("button", { name: /^(Show|Hide) password$/ });
  await expect(toggles).toHaveCount(2);
  await toggles.nth(0).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(confirm).toHaveAttribute("type", "password");
  await toggles.nth(1).click();
  await expect(confirm).toHaveAttribute("type", "text");
  await toggles.nth(0).click();
  await expect(password).toHaveAttribute("type", "password");
  await expect(confirm).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("secret1");
  await expect(confirm).toHaveValue("secret2");
  expect(await submits(page)).toBe(0);
  expect(authPosts(posts)).toEqual([]);
});

test("LR-E6 reset password: both fields have their own toggle", async ({ page }) => {
  const posts = await setup(page);
  await page.goto("/reset-password/sometoken");
  await trackSubmits(page);
  const inputs = authForm(page).locator('input[type="password"], input[type="text"]');
  await expect(inputs).toHaveCount(2);
  await inputs.nth(0).fill("secret1");
  await inputs.nth(1).fill("secret1");
  const toggles = page.getByRole("button", { name: /^(Show|Hide) password$/ });
  await expect(toggles).toHaveCount(2);
  await toggles.nth(1).click();
  await expect(inputs.nth(0)).toHaveAttribute("type", "password");
  await expect(inputs.nth(1)).toHaveAttribute("type", "text");
  expect(await submits(page)).toBe(0);
  expect(authPosts(posts)).toEqual([]);
});

test("LR-E7 the toggle has Hindi labels on Hindi pages", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/login");
  const show = page.getByRole("button", { name: "पासवर्ड दिखाएं" });
  await expect(show).toBeVisible({ timeout: 60_000 });
  await show.click();
  await expect(page.getByRole("button", { name: "पासवर्ड छिपाएं" })).toHaveAttribute("aria-pressed", "true");
});

test("LR-E8 register OTP step: the code field offers one-time-code autofill and a numeric keypad", async ({ page }) => {
  const posts = await setup(page);
  await page.goto("/register");
  const form = authForm(page);
  await form.locator('input[name="name"]').fill("Test User");
  await form.locator('input[name="email"]').fill("t@example.com");
  await form.locator('input[name="mobile"]').fill("9876543210");
  await form.locator('input[name="password"]').fill("secret1");
  await form.locator('input[name="confirmPassword"]').fill("secret1");
  await page.getByRole("button", { name: "Register", exact: true }).click();
  const otp = page.locator('input[inputmode="numeric"]');
  await expect(otp).toBeVisible({ timeout: 60_000 });
  await expect(otp).toHaveAttribute("autocomplete", "one-time-code");
  await expect(otp).toHaveAttribute("aria-label", /.+/);
  // The code box is deliberately larger than the other fields (text-lg) at every width.
  const otpPx = await otp.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(otpPx).toBeGreaterThanOrEqual(18);
  // Only the register call is an auth POST (the app may add its own background POSTs).
  expect(posts.filter((p) => p.includes("/api/auth/"))).toEqual(["POST /api/auth/register"]);
});

test("LR-E9 regression: a password mismatch is still caught, and a good login still signs in", async ({ page }) => {
  const posts = await setup(page);
  await page.goto("/register");
  const form = authForm(page);
  await form.locator('input[name="name"]').fill("Test User");
  await form.locator('input[name="email"]').fill("t@example.com");
  await form.locator('input[name="mobile"]').fill("9876543210");
  await form.locator('input[name="password"]').fill("secret1");
  await form.locator('input[name="confirmPassword"]').fill("secret2");
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByText("Passwords do not match")).toBeVisible({ timeout: 30_000 });
  expect(authPosts(posts)).toEqual([]);

  await page.goto("/login");
  const login = authForm(page);
  await login.locator('input[name="email"]').fill("t@example.com");
  await login.locator('input[name="password"]').fill("secret1");
  await page.getByRole("button", { name: "Sign in" }).click();
  // After a login the app also posts its own cart/wishlist merge; only the login itself matters here.
  await expect.poll(() => posts.includes("POST /api/auth/login")).toBe(true);
  await expect(page).toHaveURL(/localhost:5173\/$/, { timeout: 30_000 });
});

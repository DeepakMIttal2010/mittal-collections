import { test, expect } from "@playwright/test";

// Checkout login PR-1 (design v2.2, approved 2026-12-14).
//  D1  a brand-new Google customer who came from the cart goes back to /checkout after the
//      mobile-number step (today: hard-coded /account);
//  safe redirect: only the 16 customer routes (+ "/"), everything else -> "/";
//  welcome popup is never shown on /checkout, but once on the next page;
//  logged-in customer opening /login is sent on at page load only (never while a mobile step is
//      pending, never after ?expired=true); the mobile step re-opens after a reload ONLY when it was
//      really pending (sessionStorage flag), never just because a customer has no mobile.
// Google is faked: the real GIS script is replaced by a stub whose button calls the callback.
// All API calls are mocked; every non-GET that is not mocked is aborted.

test.setTimeout(120_000);

const ID = "6650a1b2c3d4e5f6a7b8c9d0";
const USER_NO_MOBILE = { _id: "u-new", name: "New Buyer", email: "new@example.com", role: "user" };
const USER_WITH_MOBILE = { _id: "u-old", name: "Old Buyer", email: "old@example.com", role: "user", mobile: "9876543210" };

const GIS_STUB = `
  window.google = { accounts: { id: {
    initialize(o) { window.__gcb = o.callback; },
    renderButton(el) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = "Mock Google"; b.setAttribute("data-testid", "mock-google");
      b.onclick = () => window.__gcb({ credential: "mock-credential" });
      el.appendChild(b);
    },
    prompt() {}, disableAutoSelect() {}, cancel() {},
  } } };
`;

/**
 * opts.google: "new" (needsMobile) | "existing"
 * opts.profile: "ok" | "fail" | "fail-then-ok"
 * opts.loggedIn: null | user object (seeds localStorage before load)
 */
async function setup(page, opts = {}) {
  const { google = "new", profile = "ok", loggedIn = null } = opts;
  const calls = { profile: 0, writes: [] };
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (url.hostname === "accounts.google.com") {
      return route.fulfill({ contentType: "application/javascript", body: GIS_STUB });
    }
    if (req.method() !== "GET") {
      calls.writes.push(`${req.method()} ${p}`);
      if (req.method() === "POST" && p === "/api/auth/google") {
        return route.fulfill({
          json: google === "new"
            ? { success: true, user: USER_NO_MOBILE, token: "mock-token", needsMobile: true }
            : { success: true, user: USER_WITH_MOBILE, token: "mock-token", needsMobile: false },
        });
      }
      if (req.method() === "PUT" && p === "/api/auth/profile") {
        calls.profile += 1;
        const fail = profile === "fail" || (profile === "fail-then-ok" && calls.profile === 1);
        return fail
          ? route.fulfill({ status: 500, json: { success: false, message: "Could not save" } })
          : route.fulfill({ json: { success: true, user: { ...USER_NO_MOBILE, mobile: "9123456780" } } });
      }
      if (req.method() === "POST" && p === "/api/auth/login") {
        return route.fulfill({ json: { success: true, user: USER_WITH_MOBILE, token: "mock-token" } });
      }
      if (req.method() === "POST" && p === "/api/auth/register") {
        return route.fulfill({ json: { success: true, message: "Verification code sent to your email" } });
      }
      if (req.method() === "POST" && p === "/api/auth/register/verify-otp") {
        return route.fulfill({ json: { success: true, user: { ...USER_WITH_MOBILE, _id: "u-otp" }, token: "mock-token" } });
      }
      return route.abort();
    }
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    // The welcome popup (and the homepage rewards strip) read rewards.loyalty and rewards.referral.
    // Without both, the page crashes into the error screen and every "no popup on /checkout"
    // check would pass for the wrong reason (same shape as cart-drawer-points.spec.js).
    if (p === "/api/rewards/public") {
      return route.fulfill({
        json: {
          success: true,
          loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 10 },
          referral: { referrerPoints: 100, referredPoints: 50 },
        },
      });
    }
    // Wishlist endpoints answer arrays; an object here throws inside WishlistContext.
    if (p.startsWith("/api/wishlist")) return route.fulfill({ json: [] });
    return route.fulfill({
      json: {
        success: true, categories: [], subcategories: [], products: [], banners: [], articles: [], sections: [],
        addresses: [], orders: [], tickets: [], notifications: [], user: loggedIn || USER_WITH_MOBILE,
        settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [], bundleRules: [] },
      },
    });
  });
  await page.addInitScript((seed) => {
    if (sessionStorage.getItem("__seeded")) return; // seed once per tab, not on every reload
    sessionStorage.setItem("__seeded", "1");
    localStorage.setItem("language", "en");
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    if (seed) {
      localStorage.setItem("user", JSON.stringify(seed));
      localStorage.setItem("token", "mock-token");
    }
    window.gtag = () => {};
  }, loggedIn);
  return calls;
}

const mobileModal = (page) => page.getByRole("heading", { name: "One last thing" });
const welcomePopup = (page) => page.getByRole("dialog", { name: "Welcome Benefits" });
// Absence must be sampled, not retried: toHaveCount(0) keeps retrying for 5s, and the popup closes
// itself after 5s, so a retried check would pass even when the popup DID open. Sample every 250ms
// for 2.5s instead, and make sure the page has not crashed (a crash hides the popup as well).
async function expectNoWelcomePopup(page) {
  for (let i = 0; i < 10; i++) {
    expect(await page.getByText("This page hit a snag").count(), "page crashed").toBe(0);
    expect(await welcomePopup(page).count(), "welcome popup is open").toBe(0);
    await page.waitForTimeout(250);
  }
}
const pathOf = (page) => new URL(page.url()).pathname + new URL(page.url()).search;
// Exact pathname, never a regex on the full URL: "/login?redirect=/checkout" also ENDS with
// "/checkout", so a /\/checkout$/ check would pass while the customer is still on the login page.
const expectPath = (page, path) =>
  expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe(path);

async function googleSignIn(page) {
  await page.getByTestId("mock-google").click({ timeout: 60_000 });
}
// Scoped to the mobile-step modal: the Register page has its own "Mobile Number" field too.
async function saveMobile(page, number = "9123456780") {
  const modal = page.locator("form").filter({ has: page.getByRole("button", { name: "Continue" }) });
  await modal.getByPlaceholder("Mobile Number").fill(number);
  await modal.getByRole("button", { name: "Continue" }).click();
}

// ---------------- D1: new Google customer ----------------
test("CL-E1 new Google customer from the cart: mobile step first, then back to /checkout", async ({ page }) => {
  await setup(page, { google: "new" });
  await page.goto("/login?redirect=/checkout");
  await googleSignIn(page);
  await expect(mobileModal(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/login"); // not sent on before the mobile step
  await saveMobile(page);
  await expectPath(page, "/checkout");
});

test("CL-E2 new Google customer with no redirect still lands on /account (unchanged)", async ({ page }) => {
  await setup(page, { google: "new" });
  await page.goto("/login");
  await googleSignIn(page);
  await saveMobile(page);
  await expectPath(page, "/account");
});

test("CL-E3 new Google customer via the Register page also returns to /checkout", async ({ page }) => {
  await setup(page, { google: "new" });
  await page.goto("/register?redirect=%2Fcheckout");
  await googleSignIn(page);
  await expect(mobileModal(page)).toBeVisible();
  await saveMobile(page);
  await expectPath(page, "/checkout");
});

test("CL-E4 existing Google customer goes straight to /checkout, no mobile step (unchanged)", async ({ page }) => {
  await setup(page, { google: "existing" });
  await page.goto("/login?redirect=/checkout");
  await googleSignIn(page);
  await expectPath(page, "/checkout");
  await expect(mobileModal(page)).toHaveCount(0);
});

test("CL-E5 email login returns to an allowed deep link (unchanged)", async ({ page }) => {
  await setup(page);
  await page.goto(`/login?redirect=${encodeURIComponent(`/my-orders/${ID}`)}`);
  await page.locator('input[name="email"]').fill("old@example.com");
  await page.locator('input[name="password"]').fill("secret-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect.poll(() => pathOf(page)).toBe(`/my-orders/${ID}`);
});

// ---------------- safe redirect ----------------
for (const bad of ["//evil.example", "/admin/reports", "/reminders/unsubscribe?t=" + "a".repeat(48)]) {
  test(`CL-E6 email login with a disallowed redirect (${bad.slice(0, 24)}) lands on /`, async ({ page }) => {
    await setup(page);
    await page.goto(`/login?redirect=${encodeURIComponent(bad)}`);
    await page.locator('input[name="email"]').fill("old@example.com");
    await page.locator('input[name="password"]').fill("secret-pass");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect.poll(() => pathOf(page)).toBe("/");
    expect(new URL(page.url()).hostname).toBe("localhost");
  });
}

// ---------------- mobile save failure ----------------
test("CL-E7 mobile save fails: modal shows the error, customer stays logged in, retry goes to /checkout", async ({ page }) => {
  await setup(page, { google: "new", profile: "fail-then-ok" });
  await page.goto("/login?redirect=/checkout");
  await googleSignIn(page);
  await saveMobile(page);
  await expect(page.getByText("Could not save")).toBeVisible();
  await expect(mobileModal(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/login");
  expect(await page.evaluate(() => localStorage.getItem("token"))).toBe("mock-token");
  await saveMobile(page);
  await expectPath(page, "/checkout");
});

test("CL-E8 mobile save fails, then reload: the mobile step re-opens (not skipped), then /checkout", async ({ page }) => {
  await setup(page, { google: "new", profile: "fail-then-ok" });
  await page.goto("/login?redirect=/checkout");
  await googleSignIn(page);
  await saveMobile(page);
  await expect(page.getByText("Could not save")).toBeVisible();
  await page.reload();
  await expect(mobileModal(page)).toBeVisible({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).toBe("/login");
  await saveMobile(page);
  await expectPath(page, "/checkout");
});

// ---------------- logged-in customer opens /login ----------------
test("CL-E9 logged-in customer opening /login with a valid redirect is sent there", async ({ page }) => {
  await setup(page, { loggedIn: USER_WITH_MOBILE });
  await page.goto("/login?redirect=/my-orders");
  await expectPath(page, "/my-orders");
});

test("CL-E10 logged-in customer opening /login with an invalid redirect goes to /", async ({ page }) => {
  await setup(page, { loggedIn: USER_WITH_MOBILE });
  await page.goto(`/login?redirect=${encodeURIComponent("//evil.example")}`);
  await expect.poll(() => pathOf(page)).toBe("/");
});

test("CL-E11 logged-in customer WITHOUT a mobile and no pending step: no forced mobile popup, sent to /checkout", async ({ page }) => {
  await setup(page, { loggedIn: USER_NO_MOBILE });
  await page.goto("/login?redirect=/checkout");
  await expectPath(page, "/checkout");
  await expect(mobileModal(page)).toHaveCount(0);
});

test("CL-E12 ?expired=true never auto-redirects, even with a stored user", async ({ page }) => {
  await setup(page, { loggedIn: USER_WITH_MOBILE });
  await page.goto("/login?expired=true&redirect=%2Fcheckout");
  await expect(page.locator('input[name="email"]')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe("/login");
});

test("CL-E13 logged-out visitor on /login?redirect=/checkout sees the form, no redirect (unchanged)", async ({ page }) => {
  await setup(page);
  await page.goto("/login?redirect=/checkout");
  await expect(page.locator('input[name="email"]')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe("/login");
});

// ---------------- welcome popup ----------------
test("CL-E14 welcome popup: not on /checkout after a Google signup, shown once on the next page", async ({ page }) => {
  await setup(page, { google: "new" });
  await page.goto("/login?redirect=/checkout");
  await googleSignIn(page);
  await saveMobile(page);
  await expectPath(page, "/checkout");
  await expectNoWelcomePopup(page);
  await page.goto("/");
  await expect(welcomePopup(page)).toBeVisible({ timeout: 60_000 });
  await welcomePopup(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.goto("/");
  await expectNoWelcomePopup(page);
});

test("CL-E15 welcome popup: not on /checkout after an email-OTP signup either", async ({ page }) => {
  await setup(page);
  await page.goto("/register?redirect=%2Fcheckout");
  const form = page.locator("form").filter({ has: page.locator('input[name="name"]') }).first();
  await form.locator('input[name="name"]').fill("Otp Buyer");
  await form.locator('input[name="email"]').fill("otp@example.com");
  await form.locator('input[name="mobile"]').fill("9876501234");
  await form.locator('input[name="password"]').fill("Strong#Pass123");
  await form.locator('input[name="confirmPassword"]').fill("Strong#Pass123");
  await form.locator('button[type="submit"]').click();
  await page.getByPlaceholder("Enter 6-digit code").fill("123456");
  await page.getByRole("button", { name: "Verify & Create Account" }).click();
  await expectPath(page, "/checkout");
  await expectNoWelcomePopup(page);
});

// ---------------- unaffected public page ----------------
test("CL-E16 /reminders/unsubscribe stays public (no login redirect)", async ({ page }) => {
  await setup(page);
  await page.goto(`/reminders/unsubscribe?t=${"a".repeat(48)}`);
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe("/reminders/unsubscribe");
});

// ---------------- Step 3 gap closure (owner-approved 2026-12-15, test-only) ----------------
const fillRegisterAndVerifyOtp = async (page) => {
  const form = page.locator("form").filter({ has: page.locator('input[name="name"]') }).first();
  await form.locator('input[name="name"]').fill("Otp Buyer");
  await form.locator('input[name="email"]').fill("otp@example.com");
  await form.locator('input[name="mobile"]').fill("9876501234");
  await form.locator('input[name="password"]').fill("Strong#Pass123");
  await form.locator('input[name="confirmPassword"]').fill("Strong#Pass123");
  await form.locator('button[type="submit"]').click();
  await page.getByPlaceholder("Enter 6-digit code").fill("123456");
  await page.getByRole("button", { name: "Verify & Create Account" }).click();
};

// R2: the Register page validates its redirect too.
test("CL-E17 OTP signup with a disallowed redirect (//evil.example) lands on /", async ({ page }) => {
  await setup(page);
  await page.goto(`/register?redirect=${encodeURIComponent("//evil.example")}`);
  await fillRegisterAndVerifyOtp(page);
  await expect.poll(() => pathOf(page), { timeout: 30_000 }).toBe("/");
  expect(new URL(page.url()).hostname).toBe("localhost");
});

// R3: a Google signup on the Register page marks the mobile step as pending, so the login page
// re-opens it (instead of skipping it) if the number was never saved.
test("CL-E18 Google signup on Register, mobile save fails: /login re-opens the mobile step, then /checkout", async ({ page }) => {
  await setup(page, { google: "new", profile: "fail-then-ok" });
  await page.goto("/register?redirect=%2Fcheckout");
  await googleSignIn(page);
  await saveMobile(page);
  await expect(page.getByText("Could not save")).toBeVisible();
  await page.goto("/login?redirect=/checkout");
  await expect(mobileModal(page)).toBeVisible({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).toBe("/login");
  await saveMobile(page);
  await expectPath(page, "/checkout");
});

// M1: once the number is saved, the pending flag is gone: opening /login later never shows the step.
test("CL-E19 after the mobile number is saved, opening /login later goes straight on (no mobile step)", async ({ page }) => {
  await setup(page, { google: "new" });
  await page.goto("/login?redirect=/checkout");
  await googleSignIn(page);
  await saveMobile(page);
  await expectPath(page, "/checkout");
  // Wait for the page itself, not only its address: leaving while its code is still loading makes the
  // app reload /checkout (lazyWithReload in AppRoutes.jsx), and Firefox then cancels the goto below.
  await expect(page.getByRole("main").getByText("Your cart is empty.")).toBeVisible({ timeout: 30_000 });
  await page.goto("/login?redirect=/my-orders", { waitUntil: "commit" });
  await expectPath(page, "/my-orders");
  await expect(mobileModal(page)).toHaveCount(0);
});

// A4: logout clears the signup flags, so the next login in this tab is not affected by them.
test("CL-E20 logout clears an unfinished mobile step: the next login is not interrupted", async ({ page }) => {
  await setup(page, { google: "new", profile: "fail" });
  await page.goto("/login");
  await googleSignIn(page);
  await saveMobile(page);
  await expect(page.getByText("Could not save")).toBeVisible();
  await page.goto("/account");
  await page.locator("button.rounded-xl", { hasText: "Logout" }).click({ timeout: 60_000 });
  await expectPath(page, "/login");
  await page.locator('input[name="email"]').fill("old@example.com");
  await page.locator('input[name="password"]').fill("secret-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expectPath(page, "/account");
  await page.goto("/login?redirect=/checkout");
  await expectPath(page, "/checkout");
  await expect(mobileModal(page)).toHaveCount(0);
});

// P3: the popup clears its flag as soon as it shows, so a reload while it is open never shows it again.
test("CL-E21 welcome popup shown once: a reload while it is open does not show it again", async ({ page }) => {
  await setup(page, { google: "new" });
  await page.goto("/login");
  await googleSignIn(page);
  await saveMobile(page);
  await expectPath(page, "/account");
  await expect(welcomePopup(page)).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expectNoWelcomePopup(page);
});

// L8: a leftover flag never opens the mobile step for a logged-out visitor.
test("CL-E22 logged-out visitor with a leftover mobile-step flag sees the login form, no mobile step", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => sessionStorage.setItem("mc_mobile_step_pending", "1"));
  await page.goto("/login?redirect=/checkout");
  await expect(page.locator('input[name="email"]')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await expect(mobileModal(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/login");
});

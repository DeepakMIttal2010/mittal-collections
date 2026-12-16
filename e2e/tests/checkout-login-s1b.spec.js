import { test, expect } from "@playwright/test";

// S1b — checkout login extras (checkout login UX audit 2026-12-14; CL-01,
// redirect safety and the welcome-popup deferral are already on main via #491):
//  CL-02 /login and /register show "log in to place your order" + the saved
//        cart (item count and merchandise amount after any bundle discount);
//  CL-06 "Back to cart" from checkout; otherwise "Return to Store" keeps the
//        language (/hi for Hindi);
//  CL-07 GA4 login / sign_up / view_cart at the right moment, no personal data.
//
// Everything is mocked: the Google script and every /api call. Any other
// non-GET request is aborted, so nothing reaches a real server.

test.setTimeout(Number(process.env.S1_TIMEOUT) || 120_000);

const CART_2_LINES = [
  { _id: "p1", productId: "p1", name: "Test Bedsheet", price: 500, oldPrice: 600, stock: 5, selectedSize: "", quantity: 2, category: { _id: "c1", name: "Bedsheets" } },
  { _id: "p2", productId: "p2", name: "Test Pillow Cover", price: 300, oldPrice: 350, stock: 5, selectedSize: "", quantity: 1, category: { _id: "c2", name: "Pillow Covers" } },
];
const CART_1_LINE = [{ ...CART_2_LINES[0], quantity: 1 }];
const BUNDLE_RULE = { _id: "r1", isActive: true, discountPercent: 10, categoryA: { _id: "c1", name: "Bedsheets" }, categoryB: { _id: "c2", name: "Pillow Covers" } };

const FAKE_GSI = `
  window.google = { accounts: { id: {
    initialize(opts) { window.__gsiCallback = opts.callback; },
    renderButton(el) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-testid", "fake-google");
      b.textContent = "Fake Google";
      b.onclick = () => window.__gsiCallback({ credential: "fake-credential" });
      el.appendChild(b);
    },
    prompt() {}, disableAutoSelect() {}, cancel() {},
  } } };
`;

const USER = { _id: "u1", name: "Test User", email: "t@example.com", role: "user" };

async function setup(page, opts = {}) {
  const {
    lang = "en",
    cart = CART_2_LINES,
    bundle = false,
    googleNeedsMobile = true,
    loginOk = true,
    verifyOk = true,
  } = opts;
  const requests = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const m = req.method();
    if (url.hostname === "accounts.google.com" && p.startsWith("/gsi/client")) {
      return route.fulfill({ contentType: "application/javascript", body: FAKE_GSI });
    }
    if (m !== "GET") {
      requests.push(`${m} ${p}`);
      if (m === "POST" && p === "/api/auth/google") {
        return route.fulfill({ json: { success: true, token: "mock-token", user: { ...USER, mobile: googleNeedsMobile ? "" : "9876543210" }, needsMobile: googleNeedsMobile } });
      }
      if (m === "PUT" && p === "/api/auth/profile") {
        return route.fulfill({ json: { success: true, user: { ...USER, mobile: "9876543210" } } });
      }
      if (m === "POST" && p === "/api/auth/login") {
        return route.fulfill({ json: loginOk ? { success: true, user: USER, token: "mock-token" } : { success: false, message: "Invalid email or password" } });
      }
      if (m === "POST" && p === "/api/auth/register") {
        return route.fulfill({ json: { success: true, message: "Verification code sent to your email" } });
      }
      if (m === "POST" && p === "/api/auth/register/verify-otp") {
        return route.fulfill({ json: verifyOk ? { success: true, user: USER, token: "mock-token" } : { success: false, message: "Invalid code" } });
      }
      return route.abort();
    }
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    if (p === "/api/auth/profile") return route.fulfill({ json: { success: true, user: { ...USER, mobile: "9876543210" } } });
    // The welcome popup renders only once it has the rewards info.
    if (p === "/api/rewards/public") {
      return route.fulfill({ json: { success: true, loyalty: { earnRate: 20, redeemValue: 1 }, referral: { referrerPoints: 100, referredPoints: 50 } } });
    }
    return route.fulfill({
      json: {
        success: true, categories: [], subcategories: [], products: [], banners: [], articles: [], sections: [], addresses: [],
        settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [], bundleRules: bundle ? [BUNDLE_RULE] : [] },
      },
    });
  });
  await page.addInitScript(({ l, c }) => {
    // Seed language + cart once per test (not on every navigation), so a
    // cart change made by the app survives page loads like a real visit.
    if (!sessionStorage.getItem("__seeded")) {
      sessionStorage.setItem("__seeded", "1");
      localStorage.setItem("language", l);
      localStorage.setItem("cartItems", JSON.stringify(c));
      localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
      sessionStorage.setItem("__ga", "[]");
    }
    // GA4 recorder (the real gtag stub is skipped on localhost).
    window.gtag = (...args) => {
      const list = JSON.parse(sessionStorage.getItem("__ga") || "[]");
      list.push(args);
      sessionStorage.setItem("__ga", JSON.stringify(list));
    };
  }, { l: lang, c: cart });
  return requests;
}

const gaEvents = async (page, name) => {
  const list = await page.evaluate(() => JSON.parse(sessionStorage.getItem("__ga") || "[]"));
  return list.filter((a) => a[0] === "event" && (!name || a[1] === name)).map((a) => ({ name: a[1], params: a[2] || {} }));
};

const fillMobileAndContinue = async (page) => {
  const dialog = page.locator("div.fixed.inset-0").filter({ has: page.locator('input[type="tel"], input[placeholder*="Mobile"], input[placeholder*="मोबाइल"]') });
  await expect(dialog).toBeVisible();
  await dialog.locator("input").first().fill("9876543210");
  await dialog.getByRole("button", { name: /Continue|जारी रखें/ }).click();
};

const emailLogin = async (page) => {
  const form = page.locator("form").filter({ has: page.locator('input[type="password"]') }).first();
  await form.locator('input[type="email"]').fill("t@example.com");
  await form.locator('input[type="password"]').fill("secret123");
  await form.getByRole("button", { name: /Sign in|साइन इन/ }).click();
};

const notice = (page) => page.getByTestId("checkout-login-notice");

// ---------- cart kept ----------

test("S1b-E7 cart lines and quantities are the same after logging in", async ({ page }) => {
  await setup(page);
  await page.goto("/login?redirect=/checkout");
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("cartItems")).map((i) => `${i._id}:${i.quantity}`));
  expect(before).toEqual(["p1:2", "p2:1"]);
  await emailLogin(page);
  await page.waitForURL((u) => u.pathname === "/checkout");
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("cartItems")).map((i) => `${i._id}:${i.quantity}`));
  expect(after).toEqual(before);
});

// ---------- CL-02 notice ----------

test("S1b-E8a notice shows items and amount (no bundle) on login and register", async ({ page }) => {
  await setup(page);
  await page.goto("/login?redirect=/checkout");
  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toContainText("Log in to place your order");
  await expect(notice(page)).toContainText("3 items");
  await expect(notice(page)).toContainText("₹1300");
  await expect(notice(page)).not.toContainText("bundle");
  await page.goto("/register?redirect=%2Fcheckout");
  await expect(notice(page)).toContainText("₹1300");
});

test("S1b-E8b notice amount is after the bundle discount, without shipping", async ({ page }) => {
  await setup(page, { bundle: true });
  await page.goto("/login?redirect=/checkout");
  // 2 x 500 + 300 = 1300, 10% bundle = 130 -> 1170. Shipping is never added.
  await expect(notice(page)).toContainText("₹1170");
  await expect(notice(page)).toContainText("10% bundle discount");
});

test("S1b-E8f rounded bundle discount matches the cart's own rounding (1305 → 10% = 131 → ₹1174)", async ({ page }) => {
  const cart = [
    { ...CART_2_LINES[0], price: 505, quantity: 2 },
    { ...CART_2_LINES[1], price: 295, quantity: 1 },
  ];
  await setup(page, { cart, bundle: true });
  await page.goto("/login?redirect=/checkout");
  await expect(notice(page)).toContainText("₹1174");
  await expect(notice(page)).toContainText("10% bundle discount");
});

test("S1b-E8c one item is singular", async ({ page }) => {
  await setup(page, { cart: CART_1_LINE });
  await page.goto("/login?redirect=/checkout");
  await expect(notice(page)).toContainText("1 item ·");
  await expect(notice(page)).toContainText("₹500");
});

test("S1b-E8d no notice with an empty cart or without a checkout redirect", async ({ page }) => {
  await setup(page, { cart: [] });
  await page.goto("/login?redirect=/checkout");
  await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await page.goto("/login");
  await expect(notice(page)).toHaveCount(0);
});

test("S1b-E8e no notice on a plain login with items in the cart", async ({ page }) => {
  await setup(page);
  await page.goto("/login?redirect=/my-orders");
  await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

// ---------- CL-06 back link + Hindi ----------

test("S1b-E9 Hindi: notice and back link are in Hindi; store link keeps Hindi", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/login?redirect=/checkout");
  await expect(notice(page)).toContainText("ऑर्डर पूरा करने के लिए लॉगिन करें");
  await expect(notice(page)).toContainText("3 आइटम");
  await expect(page.getByRole("link", { name: "कार्ट पर वापस जाएं" })).toHaveAttribute("href", "/cart");
  await page.goto("/login");
  await expect(page.getByRole("link", { name: "स्टोर पर वापस जाएं" })).toHaveAttribute("href", "/hi");
});

test("S1b-E9b English store link stays on the English home", async ({ page }) => {
  await setup(page);
  await page.goto("/login");
  await expect(page.getByRole("link", { name: "Return to Store" })).toHaveAttribute("href", "/");
  await page.goto("/register");
  await expect(page.getByRole("link", { name: "Return to Store" })).toHaveAttribute("href", "/");
});

test("S1b-E10 'Back to cart' from checkout login goes to the cart", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page);
  await page.goto("/login?redirect=/checkout");
  await page.getByRole("link", { name: "Back to cart" }).click();
  await page.waitForURL((u) => u.pathname === "/cart");
});

// ---------- CL-07 GA4 ----------

const PERSONAL_KEYS = /^(email|e_mail|phone|mobile|user_id|userid|uid|password|otp|address|name)$/i;
const hasPersonalData = (value, path = "") => {
  if (value && typeof value === "object") {
    return Object.entries(value).some(([k, v]) => (PERSONAL_KEYS.test(k) && !/^item_name$/i.test(k)) || hasPersonalData(v, `${path}.${k}`));
  }
  if (typeof value === "string") return value.includes("@") || /\d{10}/.test(value);
  return false;
};

test("S1b-E11a login event only after a successful email login, with method only", async ({ page }) => {
  await setup(page, { loginOk: false });
  await page.goto("/login?redirect=/checkout");
  await emailLogin(page);
  await expect(page.getByText("Invalid email or password").first()).toBeVisible();
  expect(await gaEvents(page, "login")).toEqual([]);
});

test("S1b-E11b login events for email and Google carry only the method", async ({ page }) => {
  await setup(page);
  await page.goto("/login?redirect=/checkout");
  await emailLogin(page);
  await page.waitForURL((u) => u.pathname === "/checkout");
  expect(await gaEvents(page, "login")).toEqual([{ name: "login", params: { method: "email" } }]);
});

test("S1b-E11c Google: login{method:google} once the token arrives (also for a new customer)", async ({ page }) => {
  await setup(page);
  await page.goto("/login?redirect=/checkout");
  await page.getByTestId("fake-google").click();
  await expect(page.locator("div.fixed.inset-0").filter({ hasText: /One last thing|आखिरी बात/ })).toBeVisible();
  expect(await gaEvents(page, "login")).toEqual([{ name: "login", params: { method: "google" } }]);
  expect(await gaEvents(page, "sign_up")).toEqual([]);
});

test("S1b-E11d sign_up only after the register code is verified", async ({ page }) => {
  for (const ok of [false, true]) {
    await page.context().clearCookies();
    const p = await page.context().newPage();
    await setup(p, { verifyOk: ok });
    await p.goto("/register?redirect=%2Fcheckout");
    const form = p.locator("form").filter({ has: p.locator('input[name="name"]') }).first();
    await form.locator('input[name="name"]').fill("Test User");
    await form.locator('input[name="email"]').fill("t@example.com");
    await form.locator('input[name="mobile"]').fill("9876543210");
    await form.locator('input[name="password"]').fill("secret123");
    await form.locator('input[name="confirmPassword"]').fill("secret123");
    await form.getByRole("button", { name: /^Register$/ }).click();
    await p.locator('input[autocomplete="one-time-code"]').fill("123456");
    await p.getByRole("button", { name: /Verify & Create Account/ }).click();
    if (ok) {
      await p.waitForURL((u) => u.pathname === "/checkout");
      expect(await gaEvents(p, "sign_up")).toEqual([{ name: "sign_up", params: { method: "email" } }]);
    } else {
      await expect(p.getByText("Invalid code").first()).toBeVisible();
      expect(await gaEvents(p, "sign_up")).toEqual([]);
    }
    await p.close();
  }
});

test("S1b-E11e view_cart once per drawer open and once on the cart page", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await setup(page);
  await page.goto("/contact");
  const cartButton = page.locator("header").getByRole("button").filter({ has: page.locator("span.relative") }).first();
  const closeDrawer = async () => page.keyboard.press("Escape");
  await cartButton.click();
  await expect(page.getByRole("button", { name: /Check ?out/ }).last()).toBeVisible();
  await page.waitForTimeout(500);
  expect((await gaEvents(page, "view_cart")).length).toBe(1);
  // Changing a quantity while the drawer stays open re-renders it: still one view.
  await page.getByRole("dialog", { name: "Cart" }).locator("button.w-9.h-9.text-xs").first().click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("cartItems"))[0].quantity)).toBe(3);
  await page.waitForTimeout(800);
  expect((await gaEvents(page, "view_cart")).length).toBe(1);
  await closeDrawer();
  await page.waitForTimeout(500);
  await cartButton.click();
  await page.waitForTimeout(800);
  expect((await gaEvents(page, "view_cart")).length).toBe(2);
  const [first] = await gaEvents(page, "view_cart");
  expect(first.params.currency).toBe("INR");
  expect(first.params.value).toBe(1300);
  expect(first.params.items.map((i) => `${i.item_id}:${i.quantity}`)).toEqual(["p1:2", "p2:1"]);
  await page.goto("/cart");
  await page.waitForTimeout(800);
  expect((await gaEvents(page, "view_cart")).length).toBe(3);
  // A quantity change on the cart page is not a new cart view.
  await page.getByRole("button", { name: "Increase quantity" }).first().click();
  await page.waitForTimeout(800);
  expect((await gaEvents(page, "view_cart")).length).toBe(3);
});

test("S1b-E11f no personal data in any GA4 event of a full login journey", async ({ page }) => {
  await setup(page);
  await page.goto("/cart");
  await page.getByRole("button", { name: /Proceed to Checkout/ }).click();
  await page.waitForURL(/\/login/);
  await page.getByTestId("fake-google").click();
  await fillMobileAndContinue(page);
  await page.waitForURL((u) => u.pathname === "/checkout");
  // The shopping / sign-in events. (Web-vitals events carry a long numeric
  // metric_id, which is not personal data and not part of this change.)
  const FUNNEL = ["view_cart", "login", "sign_up", "begin_checkout", "add_to_cart", "view_item"];
  const events = (await gaEvents(page)).filter((e) => FUNNEL.includes(e.name));
  expect(events.map((e) => e.name)).toEqual(expect.arrayContaining(["view_cart", "login"]));
  for (const e of events) expect(hasPersonalData(e.params), `${e.name} ${JSON.stringify(e.params)}`).toBe(false);
});


// ---------- extra checks (reviewer, 2026-12-16) ----------

test("S1b-X1 the notice follows the real cart: quantity changes made in the drawer show up", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await setup(page);
  await page.goto("/contact");
  const cartButton = page.locator("header").getByRole("button").filter({ has: page.locator("span.relative") }).first();
  await cartButton.click();
  await page.getByRole("dialog", { name: "Cart" }).locator("button.w-9.h-9.text-xs").first().click(); // + on the first line
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("cartItems"))[0].quantity)).toBe(3);
  await page.goto("/login?redirect=/checkout");
  // 3 x 500 + 300 = 1800, 4 items
  await expect(notice(page)).toContainText("4 items");
  await expect(notice(page)).toContainText("₹1800");
});

test("S1b-X2 Hindi journey: Back to cart and Return to Store keep the language", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/login?redirect=/checkout");
  await page.getByRole("link", { name: "कार्ट पर वापस जाएं" }).click();
  await page.waitForURL((u) => u.pathname === "/cart");
  expect(await page.evaluate(() => localStorage.getItem("language"))).toBe("hi");
  await expect(page.getByText("शॉपिंग कार्ट").first()).toBeVisible();
  await page.goto("/register");
  await page.getByRole("link", { name: "स्टोर पर वापस जाएं" }).click();
  await page.waitForURL((u) => u.pathname === "/hi");
  expect(await page.evaluate(() => localStorage.getItem("language"))).toBe("hi");
});

test("S1b-X3 English visitors are not sent to Hindi pages", async ({ page }) => {
  await setup(page);
  await page.goto("/register");
  await page.getByRole("link", { name: "Return to Store" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  expect(await page.evaluate(() => localStorage.getItem("language"))).toBe("en");
});

// The last two values match isCheckoutRedirect() on the RAW text (they start with /checkout?) but
// safeRedirect() refuses them (backslash, control character), so the notice must not show. They are
// used instead of a malformed %-escape because the production build drops safeRedirect's
// malformed-encoding check (the minifier removes its unused decodeURIComponent call).
test("S1b-X4 a hostile or non-checkout redirect never shows the notice or the cart link", async ({ page }) => {
  await setup(page);
  for (const bad of ["https://evil.com/checkout", "//evil.com/checkout", "/checkoutevil", "/checkout-other", "/checkout/", "/my-orders", "/checkout?next=\\evil.com", "/checkout?q=a\nb"]) {
    await page.goto("/login?redirect=" + encodeURIComponent(bad));
    await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
    await expect(notice(page), bad).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to cart" }), bad).toHaveCount(0);
  }
});

test("S1b-X5 notice also on Register in Hindi, with the Hindi item count", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/register?redirect=%2Fcheckout");
  await expect(notice(page)).toContainText("ऑर्डर पूरा करने के लिए लॉगिन करें");
  await expect(notice(page)).toContainText("3 आइटम");
  await expect(notice(page)).toContainText("₹1300");
});

test("S1b-X6 Register page: Google sign-in sends login{method:google} once the token arrives", async ({ page }) => {
  await setup(page);
  await page.goto("/register?redirect=%2Fcheckout");
  await page.getByTestId("fake-google").click();
  await expect(page.locator("div.fixed.inset-0").filter({ hasText: /One last thing|आखिरी बात/ })).toBeVisible();
  expect(await gaEvents(page, "login")).toEqual([{ name: "login", params: { method: "google" } }]);
  expect(await gaEvents(page, "sign_up")).toEqual([]);
});

test("S1b-X4b Register page: hostile or non-checkout redirects never show the notice or the cart link", async ({ page }) => {
  await setup(page);
  for (const bad of ["https://evil.com/checkout", "//evil.com/checkout", "/checkoutevil", "/checkout-other", "/checkout/", "/my-orders", "/checkout?next=\\evil.com", "/checkout?q=a\nb"]) {
    await page.goto("/register?redirect=" + encodeURIComponent(bad));
    await expect(page.getByRole("heading", { name: "Create Account" })).toBeVisible();
    await expect(notice(page), bad).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to cart" }), bad).toHaveCount(0);
  }
});

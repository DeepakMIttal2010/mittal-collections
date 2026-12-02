import { test, expect } from "@playwright/test";

// My Orders -> Cancel/Return audit, OR-08 (decisions final 2026-11-29).
// A cancelled order the customer paid for online shows where its refund is:
// "will be initiated within 1-2 days" until a Full Admin records it, then
// "Refund initiated · ₹amount". COD/unpaid cancelled orders show no refund
// text. In Admin Orders only a Full Admin gets "Mark refund initiated".
// API fully mocked in the browser; every non-GET is aborted except the one
// refund-initiated PUT this feature makes, answered here.

test.setTimeout(120_000);

const DAY = 24 * 60 * 60 * 1000;
const cancelledOrder = (overrides = {}) => ({
  _id: "665f00000000000000aaa111",
  orderStatus: "Cancelled",
  paymentMethod: "Razorpay",
  isPaid: true,
  totalPrice: 999,
  itemsPrice: 999,
  createdAt: new Date(Date.now() - 2 * DAY).toISOString(),
  cancelledAt: new Date(Date.now() - DAY).toISOString(),
  orderItems: [{ _id: "l1", product: "p1", name: "Test Bedsheet", image: "", price: 999, quantity: 1, size: "" }],
  shippingAddress: { fullName: "Test", address: "1 Test St", city: "Ghaziabad", state: "Uttar Pradesh", pincode: "201001", mobile: "9000000000" },
  statusHistory: [],
  isActive: true,
  ...overrides,
});

async function customerSetup(page, order, lang = "en") {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    const p = url.pathname;
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (p === "/api/orders/myorders") return json({ orders: [order] });
    if (p === `/api/orders/${order._id}`) return json({ order });
    if (p === "/api/settings") return json({ settings: { freeShippingThreshold: 499, codCharge: 50, shippingTiers: [] } });
    if (p === "/api/rewards/public") {
      return json({ loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 0.1, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } });
    }
    return json({ products: [], categories: [], subcategories: [], returns: [] });
  });
  await page.addInitScript((lang) => {
    if (!localStorage.getItem("language")) localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    localStorage.setItem("token", "e2e-token");
    localStorage.setItem("user", JSON.stringify({ _id: "u1", name: "Test", email: "t@example.com", role: "user" }));
  }, lang);
}

const DUE_EN = "Refund will be initiated within 1–2 days. You'll see the exact amount here once it's initiated.";
const DUE_HI = "रिफंड 1–2 दिनों के भीतर शुरू किया जाएगा। रिफंड शुरू होने के बाद उसकी सही राशि यहाँ दिखेगी।";
const DONE_EN = "Refund initiated · ₹999 · to your original payment method, usually credited within 5–7 business days.";
const DONE_HI = "रिफंड शुरू कर दिया गया है · ₹999 · मूल भुगतान माध्यम में, आमतौर पर 5–7 कार्यदिवसों में।";

test.describe("OR-08 customer pages", () => {
  test("R-E1 paid + cancelled, refund not yet initiated: 'within 1-2 days' (EN + HI)", async ({ page }) => {
    await customerSetup(page, cancelledOrder());
    await page.goto("/my-orders");
    await expect(page.getByText(DUE_EN)).toBeVisible();
    await page.evaluate(() => localStorage.setItem("language", "hi"));
    await page.reload();
    await expect(page.getByText(DUE_HI)).toBeVisible();
  });

  test("R-E2 refund initiated: amount shown on My Orders and the order page (EN + HI)", async ({ page }) => {
    const order = cancelledOrder({ refundAmount: 999, refundInitiatedAt: new Date().toISOString() });
    await customerSetup(page, order);
    await page.goto("/my-orders");
    await expect(page.getByText(DONE_EN)).toBeVisible();
    await page.goto(`/my-orders/${order._id}`);
    await expect(page.getByText(DONE_EN)).toBeVisible();
    await page.evaluate(() => localStorage.setItem("language", "hi"));
    await page.reload();
    await expect(page.getByText(DONE_HI)).toBeVisible();
  });

  test("R-E3 guard: a cancelled COD order shows no refund text", async ({ page }) => {
    await customerSetup(page, cancelledOrder({ paymentMethod: "COD", isPaid: false }));
    await page.goto("/my-orders");
    await expect(page.getByText("This order was cancelled.")).toBeVisible();
    await expect(page.getByText(/Refund/)).toHaveCount(0);
  });
});

const FULL_ADMIN = { _id: "admin-1", name: "Owner", email: "owner@example.invalid", role: "admin" };
const STAFF = { _id: "staff-1", name: "Staff", email: "staff@example.invalid", role: "admin", adminRole: { _id: "r1", name: "Orders", permissions: ["orders"], writeAccess: ["orders:modified"] } };

async function adminSetup(page, user, orders) {
  const calls = [];
  await page.addInitScript((user) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(user));
  }, user);
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && url.port !== "5173";
    if (!isApi) return req.method() === "GET" ? route.continue() : route.abort();
    const refund = url.pathname.match(/^\/api\/orders\/([^/]+)\/refund-initiated$/);
    if (refund && req.method() === "PUT") {
      const body = req.postDataJSON();
      calls.push({ id: refund[1], body });
      const order = orders.find((o) => o._id === refund[1]);
      const silent = body.notifyCustomer === false;
      Object.assign(order, {
        refundAmount: body.amount,
        refundInitiatedAt: body.refundedOn ? `${body.refundedOn}T06:30:00.000Z` : new Date().toISOString(),
        ...(silent ? { refundEmailSkippedAt: new Date().toISOString() } : { refundEmailSentAt: new Date().toISOString() }),
      });
      return route.fulfill({ json: { success: true, alreadyMarked: false, emailSent: true, order } });
    }
    if (req.method() !== "GET") return route.abort();
    if (url.pathname === "/api/orders") return route.fulfill({ json: { success: true, orders } });
    return route.fulfill({ json: { success: true } });
  });
  return calls;
}

test.describe("OR-08 admin", () => {
  test("R-E4 Full Admin marks the refund: amount + optional reference are sent, the row then shows it", async ({ page }) => {
    const orders = [cancelledOrder({ user: { _id: "u1", name: "Asha", email: "a@example.invalid" } })];
    const calls = await adminSetup(page, FULL_ADMIN, orders);
    await page.goto("/admin/orders");
    await expect(page.getByText("💸 Refund due").first()).toBeVisible();
    const answers = ["999", "rfnd_ABC123"];
    page.on("dialog", (dialog) => (dialog.type() === "prompt" ? dialog.accept(answers.shift()) : dialog.accept()));
    await page.getByRole("button", { name: "Mark refund initiated" }).first().click();
    await expect.poll(() => calls).toEqual([{ id: orders[0]._id, body: { amount: 999, reference: "rfnd_ABC123" } }]);
    await expect(page.getByText(/Refund ₹999 marked/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark refund initiated" })).toHaveCount(0);
  });

  test("R-E4b the reference is optional: cancelling its prompt still records the amount", async ({ page }) => {
    const orders = [cancelledOrder({ user: { _id: "u1", name: "Asha", email: "a@example.invalid" } })];
    const calls = await adminSetup(page, FULL_ADMIN, orders);
    await page.goto("/admin/orders");
    let prompts = 0;
    page.on("dialog", (dialog) => {
      if (dialog.type() !== "prompt") return dialog.accept();
      prompts += 1;
      return prompts === 1 ? dialog.accept("999") : dialog.dismiss();
    });
    await page.getByRole("button", { name: "Mark refund initiated" }).first().click();
    await expect.poll(() => calls).toEqual([{ id: orders[0]._id, body: { amount: 999 } }]);
  });

  // C′: a refund made weeks earlier, recorded with its real date and no
  // customer email.
  test("R-E6 a past refund: date entered, 'send email?' cancelled -> refundedOn + notifyCustomer:false, row says no email", async ({ page }) => {
    const orders = [cancelledOrder({ user: { _id: "u1", name: "Asha", email: "a@example.invalid" } })];
    const calls = await adminSetup(page, FULL_ADMIN, orders);
    await page.goto("/admin/orders");
    const answers = ["999", "rfnd_ABC123", "2026-10-31"];
    let confirmText = "";
    page.on("dialog", (dialog) => {
      if (dialog.type() === "prompt") return dialog.accept(answers.shift());
      if (dialog.type() === "confirm") {
        confirmText = dialog.message();
        return dialog.dismiss();
      }
      return dialog.accept();
    });
    await page.getByRole("button", { name: "Mark refund initiated" }).first().click();
    await expect.poll(() => calls).toEqual([
      { id: orders[0]._id, body: { amount: 999, reference: "rfnd_ABC123", refundedOn: "2026-10-31", notifyCustomer: false } },
    ]);
    expect(confirmText).toMatch(/email/i);
    await expect(page.getByText(/Refund ₹999 marked · no email/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry email" })).toHaveCount(0);
  });

  test("R-E5 restricted staff see the refund status but no button", async ({ page }) => {
    const orders = [cancelledOrder({ user: { _id: "u1", name: "Asha", email: "a@example.invalid" } })];
    await adminSetup(page, STAFF, orders);
    await page.goto("/admin/orders");
    await expect(page.getByText("💸 Refund due").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark refund initiated" })).toHaveCount(0);
  });
});

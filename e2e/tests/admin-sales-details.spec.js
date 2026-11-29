import { test, expect } from "@playwright/test";

// SC-2: the Revenue, Orders and Avg. Order Value tiles on the Reports page
// open detail lists (shared DetailListModal). Revenue lines total the tile;
// Orders shows orders PLACED (status filter, basis note); AOV shows
// "Revenue ÷ sales = AOV" over the revenue lines. Email/phone columns only
// when the server allows them; order IDs link to the Orders page only for
// viewers with the Orders permission (D7).
//
// API fully mocked inside the browser; every non-GET request is aborted.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const REPORTS_ONLY = {
  _id: "staff-1",
  name: "E2E Analyst",
  email: "e2e-analyst@example.invalid",
  role: "admin",
  adminRole: { _id: "role-1", name: "Reports Only", permissions: ["reports"], writeAccess: [] },
};

const DEV_PORTS = new Set(["5173", "5174", "5175"]);

const REPORT = {
  success: true,
  summary: {
    totalRevenue: 1098, posRevenue: 550, totalOrders: 3, avgOrderValue: 549, totalCustomers: 16,
    totalVisits: 0, uniqueVisitors: 0, newVisitors: 0, returningVisitors: 0,
    revenueBreakdown: { onlineSales: 553, deliveryCodIncome: 50, onlineDiscounts: 55, posSales: 553, posDiscounts: 3, refunds: 0 },
  },
  growth: { revenue: null, orders: null },
  funnel: { visitors: 0, productViewers: 0, cartViewers: 0, checkoutViewers: 0, ordersPlaced: 0 },
  search: { totalSearches: 0, topSearches: [], zeroResultSearches: [] },
  cartAbandonment: { abandonedCount: 0, abandonedValue: 0, reminderSentAwaitingRecovery: 0 },
  loyalty: { pointsEarned: 0, pointsRedeemed: 0, pointsExpired: 0, redemptionRate: null, referralSignups: 0, referralConversions: 0, referralPointsPaid: 0 },
  salesOverTime: [], ordersByStatus: [], topProducts: [], revenueByCategory: [], visitsOverTime: [], topPages: [], deviceBreakdown: [], locationBreakdown: [],
};

const ORDER_ID = "665f0000000000000000a001";
const customer = (pii) => (pii ? { id: "u-1", name: "Asha Verma", email: "asha@example.invalid", mobile: "9800000001" } : { id: "u-1", name: "Asha Verma" });

async function mockApi(page, { piiAllowed = true, orderLinks = true } = {}) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    if (url.pathname === "/api/admin/reports/sales-details") {
      calls.push(url);
      const metric = url.searchParams.get("metric");
      const rows =
        metric === "orders"
          ? [{ id: ORDER_ID, orderId: ORDER_ID, date: "2026-11-10T06:00:00.000Z", customer: customer(piiAllowed), status: "Shipped", paymentMethod: "COD", total: 549 }]
          : [
              { id: ORDER_ID, kind: "online", orderId: ORDER_ID, date: "2026-11-10T06:00:00.000Z", customer: customer(piiAllowed), sales: 553, delivery: 50, discount: 55, net: 548 },
              { id: "pos-1", kind: "pos", saleId: "pos-1", date: "2026-11-23T06:00:00.000Z", customer: { id: null, name: "Walk-in" }, sales: 553, delivery: 0, discount: 3, net: 550 },
            ];
      return route.fulfill({
        json: {
          success: true, metric, piiAllowed, orderLinks, rows, total: rows.length, page: 1, limit: 25, totalPages: 1, truncated: false,
          totals: metric === "orders" ? { count: rows.length } : { net: 1098, salesCount: 2, aov: 549 },
        },
      });
    }
    if (url.pathname === "/api/admin/reports") return route.fulfill({ json: REPORT });
    return route.fulfill({ json: { success: false } });
  });
  return calls;
}

const loginAs = (context, user) =>
  context.addInitScript((u) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(u));
  }, user);

const openTile = async (page, tile, dialogName) => {
  await page.getByRole("button", { name: tile }).first().click();
  const dialog = page.getByRole("dialog", { name: dialogName });
  await expect(dialog).toBeVisible();
  return dialog;
};

test.describe("Reports: Revenue, Orders and AOV detail lists (SC-2)", () => {
  test("S1 Revenue opens its lines for the page's range, totalling the tile", async ({ page, context }) => {
    const calls = await mockApi(page);
    await loginAs(context, FULL_ADMIN);
    await page.goto("/admin/reports");

    const dialog = await openTile(page, /Revenue —/i, /revenue/i);
    await expect(dialog.getByRole("row").filter({ hasText: "Asha Verma" })).toHaveCount(1);
    await expect(dialog.getByRole("row").filter({ hasText: /pos/i })).toHaveCount(1);
    await expect(dialog).toContainText("₹1,098");
    await expect.poll(() => calls.some((u) => u.searchParams.get("metric") === "revenue" && u.searchParams.get("startDate") && u.searchParams.get("endDate"))).toBe(true);

    await dialog.getByLabel(/^type/i).selectOption("refund");
    await expect.poll(() => calls.some((u) => u.searchParams.get("type") === "refund")).toBe(true);
  });

  test("S2 Orders lists orders placed, with a status filter and a note on the different basis", async ({ page, context }) => {
    const calls = await mockApi(page);
    await loginAs(context, FULL_ADMIN);
    await page.goto("/admin/reports");

    const dialog = await openTile(page, /Orders —/i, /orders/i);
    await expect(dialog.getByText(/placed/i).first()).toBeVisible();
    await expect(dialog.getByRole("row").filter({ hasText: "Shipped" })).toHaveCount(1);
    await dialog.getByLabel(/^status/i).selectOption("Cancelled");
    await expect.poll(() => calls.some((u) => u.searchParams.get("metric") === "orders" && u.searchParams.get("status") === "Cancelled")).toBe(true);
  });

  test("S3 Avg. Order Value opens the revenue lines with Revenue ÷ sales = AOV", async ({ page, context }) => {
    const calls = await mockApi(page);
    await loginAs(context, FULL_ADMIN);
    await page.goto("/admin/reports");

    const dialog = await openTile(page, /Avg\. Order Value/i, /order value/i);
    await expect(dialog).toContainText(/₹1,098\s*÷\s*2\s*(sales)?\s*=\s*₹549/);
    await expect.poll(() => calls.some((u) => u.searchParams.get("metric") === "revenue")).toBe(true);
  });

  test("S4 Reports-only staff: no email/phone columns and order IDs aren't links", async ({ page, context }) => {
    await mockApi(page, { piiAllowed: false, orderLinks: false });
    await loginAs(context, REPORTS_ONLY);
    await page.goto("/admin/reports");

    const dialog = await openTile(page, /Orders —/i, /orders/i);
    await expect(dialog.getByRole("columnheader", { name: /customer/i })).toBeVisible();
    await expect(dialog.getByRole("columnheader", { name: /email/i })).toHaveCount(0);
    await expect(dialog.getByRole("columnheader", { name: /phone|mobile/i })).toHaveCount(0);
    await expect(dialog).toContainText(ORDER_ID);
    await expect(dialog.locator('a[href*="/admin/orders"]')).toHaveCount(0);
  });
});

import { test, expect } from "@playwright/test";

// SC-3a: rows of the Reports page's sales sections open detail lists, and
// the Loyalty list moves onto the shared DetailListModal.
//   - Orders by Status row -> "Orders placed" list with that status chosen
//   - Top Selling Products row -> that product's order-item lines (metric=items)
//   - Revenue by Category row -> that category's lines
//   - counts read "1 order" / "1 record", not "1 orders" / "1 records"
//   - the Loyalty list shows the shared footer ("Page 1 of 1 · 1 record")
// (The footer text runs straight into the "Previous" button in the page
// text, so "1 record" is checked as not followed by "s" rather than with \b.)
//
// API fully mocked inside the browser; every non-GET request is aborted.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const PRODUCT_ID = "665f0000000000000000b001";
const CATEGORY_ID = "665f0000000000000000c001";
const ORDER_ID = "665f0000000000000000a001";

const REPORT = {
  success: true,
  summary: {
    totalRevenue: 1098, posRevenue: 550, totalOrders: 5, avgOrderValue: 549, totalCustomers: 16,
    totalVisits: 0, uniqueVisitors: 0, newVisitors: 0, returningVisitors: 0,
    revenueBreakdown: { onlineSales: 553, deliveryCodIncome: 50, onlineDiscounts: 55, posSales: 553, posDiscounts: 3, refunds: 0 },
  },
  growth: { revenue: null, orders: null },
  funnel: { visitors: 0, productViewers: 0, cartViewers: 0, checkoutViewers: 0, ordersPlaced: 0 },
  search: { totalSearches: 0, topSearches: [], zeroResultSearches: [] },
  cartAbandonment: { abandonedCount: 0, abandonedValue: 0, reminderSentAwaitingRecovery: 0 },
  loyalty: { pointsEarned: 36, pointsRedeemed: 0, pointsExpired: 0, redemptionRate: 0, referralSignups: 0, referralConversions: 0, referralPointsPaid: 0 },
  salesOverTime: [],
  ordersByStatus: [{ _id: "Delivered", count: 3 }, { _id: "Cancelled", count: 2 }],
  topProducts: [{ _id: PRODUCT_ID, name: "Tulip Comforter", unitsSold: 3, revenue: 1480 }],
  revenueByCategory: [{ _id: CATEGORY_ID, name: "Comforters", revenue: 1780 }],
  visitsOverTime: [], topPages: [], deviceBreakdown: [], locationBreakdown: [],
};

const customer = { id: "u-1", name: "Asha Verma", email: "asha@example.invalid", mobile: "9800000001" };

async function mockApi(page, { orderRows = 2 } = {}) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    const base = { success: true, piiAllowed: true, orderLinks: true, page: 1, limit: 25, totalPages: 1, truncated: false };
    if (url.pathname === "/api/admin/reports/sales-details") {
      calls.push(url);
      const metric = url.searchParams.get("metric");
      if (metric === "items") {
        const rows = [{ id: `${ORDER_ID}:0`, orderId: ORDER_ID, date: "2026-11-10T06:00:00.000Z", customer, productName: "Tulip Comforter", quantity: 2, unitPrice: 500, lineTotal: 1000 }];
        return route.fulfill({ json: { ...base, metric, rows, total: 1, totals: { revenue: 1480, units: 3 } } });
      }
      const rows = Array.from({ length: orderRows }, (_, i) => ({
        id: `o-${i}`, orderId: `${ORDER_ID.slice(0, -1)}${i}`, date: "2026-11-10T06:00:00.000Z", customer, status: "Cancelled", paymentMethod: "COD", total: 300,
      }));
      return route.fulfill({ json: { ...base, metric, rows, total: rows.length, totals: { count: rows.length } } });
    }
    if (url.pathname === "/api/admin/reports/loyalty-details") {
      calls.push(url);
      const rows = [{ id: "tx-1", date: "2026-11-09T03:08:00.000Z", customer, order: { id: ORDER_ID }, points: 36, type: "earned", source: "order", description: "Earned on order" }];
      return route.fulfill({ json: { ...base, metric: url.searchParams.get("metric"), snapshot: false, rows, total: 1, totalPoints: 36 } });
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

const open = async (page, context, opts) => {
  const calls = await mockApi(page, opts);
  await loginAs(context, FULL_ADMIN);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: /orders by status/i })).toBeVisible();
  return calls;
};

test.describe("Reports: sales sections drill-down (SC-3a)", () => {
  test("X1 an Orders by Status row opens the Orders placed list with that status chosen", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /^cancelled/i }).click();
    const dialog = page.getByRole("dialog", { name: /orders placed/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(/^status/i)).toHaveValue("Cancelled");
    await expect.poll(() => calls.some((u) => u.searchParams.get("metric") === "orders" && u.searchParams.get("status") === "Cancelled")).toBe(true);
  });

  test("X2 a Top Selling Products row opens that product's item lines, totalling the section", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /tulip comforter/i }).click();
    const dialog = page.getByRole("dialog", { name: /tulip comforter/i });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("₹1,480");
    await expect(dialog).toContainText(/before discounts/i);
    await expect.poll(() => calls.some((u) => u.searchParams.get("metric") === "items" && u.searchParams.get("productId") === PRODUCT_ID)).toBe(true);
  });

  test("X3 a Revenue by Category row opens that category's item lines", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /^comforters/i }).click();
    const dialog = page.getByRole("dialog", { name: /comforters/i });
    await expect(dialog).toBeVisible();
    await expect.poll(() => calls.some((u) => u.searchParams.get("metric") === "items" && u.searchParams.get("categoryId") === CATEGORY_ID)).toBe(true);
  });

  test("X4 counts use the singular for one: '1 order placed' and '1 record'", async ({ page, context }) => {
    await open(page, context, { orderRows: 1 });
    await page.getByRole("button", { name: /Orders —/i }).click();
    const dialog = page.getByRole("dialog", { name: /orders placed/i });
    await expect(dialog).toContainText("1 order placed");
    await expect(dialog).toContainText(/·\s*1 record(?!s)/);
    await expect(dialog).not.toContainText(/1 orders|1 records/);
  });

  test("X5 the Loyalty list uses the shared list: footer 'Page 1 of 1 · 1 record'", async ({ page, context }) => {
    await open(page, context);
    await page.getByRole("button", { name: /points earned/i }).first().click();
    const dialog = page.getByRole("dialog", { name: /points earned/i });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/Page 1 of 1\s*·\s*1 record(?!s)/);
    await expect(dialog).not.toContainText(/1 records/);
  });
});

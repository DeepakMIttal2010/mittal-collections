import { test, expect } from "@playwright/test";

// SC-3b: rows of the Reports page's traffic sections open detail lists.
//   - Conversion Funnel step -> its visits (step=...); "Placed an Order" -> Orders placed
//   - Most Visited Pages row (its visits count) -> visits to that page (path=...)
//   - Visits by Device row -> visits from that device (device=...)
//   - Visitor Locations row -> visits from that place (raw country/region/city keys)
//   - Top Search / Zero-Result Search row -> that query's searches (query=..., zero=1)
// Visit lists show time, page, device and location only -- no visitor column.
//
// API fully mocked inside the browser; every non-GET request is aborted.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const DEV_PORTS = new Set(["5173", "5174", "5175"]);

const REPORT = {
  success: true,
  summary: { totalRevenue: 0, posRevenue: 0, totalOrders: 4, avgOrderValue: 0, totalCustomers: 1, totalVisits: 90, uniqueVisitors: 40, newVisitors: 30, returningVisitors: 10 },
  growth: { revenue: null, orders: null },
  funnel: { visitors: 40, productViewers: 22, cartViewers: 9, checkoutViewers: 5, ordersPlaced: 4 },
  search: {
    totalSearches: 4,
    topSearches: [{ query: "flannel", count: 3, avgResults: 5.3 }],
    zeroResultSearches: [{ query: "velvet", count: 1 }],
  },
  cartAbandonment: { abandonedCount: 0, abandonedValue: 0, reminderSentAwaitingRecovery: 0 },
  loyalty: { pointsEarned: 0, pointsRedeemed: 0, pointsExpired: 0, redemptionRate: null, referralSignups: 0, referralConversions: 0, referralPointsPaid: 0 },
  salesOverTime: [], ordersByStatus: [], topProducts: [], revenueByCategory: [], visitsOverTime: [],
  topPages: [{ _id: "/cart", visits: 12 }],
  deviceBreakdown: [{ _id: "mobile", count: 30 }],
  locationBreakdown: [{ country: "IN", region: "Uttar Pradesh", city: "Ghaziabad", visits: 7, uniqueVisitors: 4, key: { country: "IN", region: "UP", city: "Ghaziabad" } }],
};

async function mockApi(page) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    const base = { success: true, page: 1, limit: 25, totalPages: 1, truncated: false };
    if (url.pathname === "/api/admin/reports/traffic-details") {
      calls.push(url);
      if (url.searchParams.get("metric") === "searches") {
        const rows = [{ id: "s1", query: url.searchParams.get("query"), date: "2026-11-05T06:30:00.000Z", resultCount: 0 }];
        return route.fulfill({ json: { ...base, rows, total: 1, totals: { searches: 1 } } });
      }
      const rows = [{ id: "pv1", date: "2026-11-10T06:30:00.000Z", path: "/cart", device: "mobile", country: "IN", region: "UP", city: "Ghaziabad" }];
      return route.fulfill({ json: { ...base, rows, total: 1, totals: { visits: 1, visitors: 1 } } });
    }
    if (url.pathname === "/api/admin/reports/sales-details") {
      calls.push(url);
      return route.fulfill({ json: { ...base, piiAllowed: true, orderLinks: true, rows: [], total: 0, totals: { count: 0 } } });
    }
    if (url.pathname === "/api/admin/reports") return route.fulfill({ json: REPORT });
    return route.fulfill({ json: { success: false } });
  });
  return calls;
}

const open = async (page, context) => {
  const calls = await mockApi(page);
  await context.addInitScript((u) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(u));
  }, FULL_ADMIN);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: /conversion funnel/i })).toBeVisible();
  return calls;
};

const called = (calls, params) => () =>
  calls.some((u) => Object.entries(params).every(([k, v]) => u.searchParams.get(k) === v));

test.describe("Reports: traffic sections drill-down (SC-3b)", () => {
  test("T1 a funnel step opens its visits; 'Placed an Order' opens Orders placed", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /^viewed a product/i }).click();
    const dialog = page.getByRole("dialog", { name: /viewed a product/i });
    await expect(dialog).toBeVisible();
    await expect.poll(called(calls, { metric: "visits", step: "product" })).toBe(true);
    await expect(dialog.getByRole("columnheader", { name: /visitor/i })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: /^placed an order/i }).click();
    await expect(page.getByRole("dialog", { name: /orders placed/i })).toBeVisible();
    await expect.poll(called(calls, { metric: "orders" })).toBe(true);
  });

  test("T2 a Most Visited Pages row's visit count opens visits to that page", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /12 visits/i }).click();
    await expect(page.getByRole("dialog", { name: /\/cart/ })).toBeVisible();
    await expect.poll(called(calls, { metric: "visits", path: "/cart" })).toBe(true);
  });

  test("T3 a Visits by Device row opens visits from that device", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /^mobile/i }).click();
    await expect(page.getByRole("dialog", { name: /mobile/i })).toBeVisible();
    await expect.poll(called(calls, { metric: "visits", device: "mobile" })).toBe(true);
  });

  test("T4 a Visitor Locations row opens visits from that place, by the raw keys", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /ghaziabad/i }).click();
    await expect(page.getByRole("dialog", { name: /ghaziabad/i })).toBeVisible();
    await expect.poll(called(calls, { metric: "visits", country: "IN", region: "UP", city: "Ghaziabad" })).toBe(true);
  });

  test("T5 search rows open that query's searches; the zero-result row asks for zero=1", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: /^flannel/i }).click();
    const dialog = page.getByRole("dialog", { name: /flannel/i });
    await expect(dialog).toBeVisible();
    await expect.poll(called(calls, { metric: "searches", query: "flannel" })).toBe(true);
    await dialog.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: /^velvet/i }).click();
    await expect.poll(called(calls, { metric: "searches", query: "velvet", zero: "1" })).toBe(true);
  });
});

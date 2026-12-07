import { test, expect } from "@playwright/test";

// Traffic quality switch on the Reports page (owner decision 2026-12-03,
// default changed by the owner on 2026-12-07).
//   - Default "Exclude likely automated": the page opens asking the server for
//     traffic=human and shows those numbers, with the all-traffic totals as a
//     small note ("... including likely automated"). The choice is NOT
//     remembered: a reload opens in the default again.
//   - "All traffic" is one click away: it asks without the traffic parameter
//     (the server's own default is still "all"), shows the full numbers plus
//     how many remain without likely-automated visits.
//   - The drill-downs opened from the page follow the switch.
//   - Location rows made only of likely-automated visits are labelled (they
//     only exist in All traffic).
//
// API fully mocked inside the browser; every non-GET request is aborted.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const DEV_PORTS = new Set(["5173", "5174", "5175"]);

const QUALITY = { allVisits: 1114, allVisitors: 647, likelyAutomatedVisits: 272, likelyAutomatedVisitors: 259, humanVisits: 842, humanVisitors: 388 };

const report = (human) => ({
  success: true,
  summary: {
    totalRevenue: 0, posRevenue: 0, totalOrders: 0, avgOrderValue: 0, totalCustomers: 17,
    totalVisits: human ? 842 : 1114, uniqueVisitors: human ? 388 : 647, newVisitors: human ? 376 : 635, returningVisitors: 12,
  },
  growth: { revenue: null, orders: null },
  funnel: { visitors: human ? 388 : 647, productViewers: human ? 250 : 394, cartViewers: 0, checkoutViewers: 3, ordersPlaced: 0 },
  trafficQuality: { mode: human ? "human" : "all", ...QUALITY },
  search: { totalSearches: 0, topSearches: [], zeroResultSearches: [] },
  cartAbandonment: { abandonedCount: 0, abandonedValue: 0, reminderSentAwaitingRecovery: 0 },
  loyalty: { pointsEarned: 0, pointsRedeemed: 0, pointsExpired: 0, redemptionRate: null, referralSignups: 0, referralConversions: 0, referralPointsPaid: 0 },
  salesOverTime: [], ordersByStatus: [], topProducts: [], revenueByCategory: [], visitsOverTime: [],
  topPages: [{ _id: "/cart", visits: 12 }],
  deviceBreakdown: [{ _id: "Mobile", count: 771 }],
  locationBreakdown: human
    ? [{ country: "IN", region: "Unknown", city: "Unknown", visits: 368, uniqueVisitors: 154, likelyAutomatedVisits: 0, key: { country: "IN", region: "", city: "" } }]
    : [
        { country: "IN", region: "Unknown", city: "Unknown", visits: 368, uniqueVisitors: 154, likelyAutomatedVisits: 0, key: { country: "IN", region: "", city: "" } },
        { country: "JP", region: "Unknown", city: "Unknown", visits: 171, uniqueVisitors: 170, likelyAutomatedVisits: 171, key: { country: "JP", region: "", city: "" } },
      ],
});

async function mockApi(page) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    calls.push(url);
    const base = { success: true, page: 1, limit: 25, totalPages: 1, truncated: false };
    if (url.pathname === "/api/admin/reports") return route.fulfill({ json: report(url.searchParams.get("traffic") === "human") });
    if (url.pathname === "/api/admin/reports/traffic-details") {
      return route.fulfill({ json: { ...base, rows: [], total: 0, totals: { visits: 0, visitors: 0 } } });
    }
    if (url.pathname === "/api/admin/visits") return route.fulfill({ json: { success: true, visits: [], total: 0, page: 1, limit: 25, totalPages: 1 } });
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

const reportCalls = (calls) => calls.filter((u) => u.pathname === "/api/admin/reports");
const called = (calls, path, params) => () =>
  calls.some((u) => u.pathname === path && Object.entries(params).every(([k, v]) => u.searchParams.get(k) === v));

test.describe("Reports: likely-automated traffic switch", () => {
  test("Q1 opens on Exclude likely automated, asks for traffic=human, and still notes the all-traffic totals", async ({ page, context }) => {
    const calls = await open(page, context);
    await expect(page.getByRole("button", { name: "Exclude likely automated" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "All traffic" })).toHaveAttribute("aria-pressed", "false");
    expect(reportCalls(calls).length).toBeGreaterThan(0);
    expect(reportCalls(calls).every((u) => u.searchParams.get("traffic") === "human")).toBe(true);
    await expect(page.getByText("388", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/647 including likely automated/i).first()).toBeVisible();
  });

  test("Q2 All traffic is one click away: asks without the traffic parameter and shows the full numbers", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("button", { name: "All traffic" }).click();
    await expect.poll(() => reportCalls(calls).some((u) => !u.searchParams.has("traffic"))).toBe(true);
    await expect(page.getByRole("button", { name: "All traffic" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Exclude likely automated" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText("647", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/388 excluding likely automated/i).first()).toBeVisible();
    // Funnel "Viewed a Product" shows the all-traffic number now (the number shares its element with the drop-off %).
    await expect(page.getByRole("button", { name: /^Viewed a Product\s*394\b/ })).toBeVisible();
  });

  test("Q3 a location made only of likely-automated visits is labelled, and only exists in All traffic", async ({ page, context }) => {
    await open(page, context);
    // Location table rows read City, State, Country, Visits, Unique Visitors.
    const row = (country) => page.getByRole("row").filter({ has: page.getByRole("cell", { name: country, exact: true }) });
    await expect(row("JP")).toHaveCount(0); // not in the default view

    await page.getByRole("button", { name: "All traffic" }).click();

    await expect(row("JP")).toHaveCount(1);
    await expect(row("JP").getByText("Likely automated")).toBeVisible();
    await expect(row("IN").getByText("Likely automated")).toHaveCount(0);
  });

  test("Q5 Export CSV says which traffic it covers and carries both numbers", async ({ page, context }) => {
    await open(page, context);
    const csv = async () => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).first().click()]);
      const fs = require("fs");
      return fs.readFileSync(await download.path(), "utf8");
    };
    const human = await csv();
    expect(human).toContain("Traffic: Exclude likely automated");
    expect(human).toMatch(/Unique Visitors[^\n]*\n[^\n]*\b388\b/);

    await page.getByRole("button", { name: "All traffic" }).click();
    await expect(page.getByRole("button", { name: "All traffic" })).toHaveAttribute("aria-pressed", "true");
    const all = await csv();
    expect(all).toContain("Traffic: All traffic");
    expect(all).toContain("Likely Automated Visits");
    expect(all).toContain("272");
  });

  test("Q6 the choice is not remembered: after All traffic, a reload opens on Exclude likely automated again", async ({ page, context }) => {
    await open(page, context);
    await page.getByRole("button", { name: "All traffic" }).click();
    await expect(page.getByRole("button", { name: "All traffic" })).toHaveAttribute("aria-pressed", "true");

    await page.reload();

    await expect(page.getByRole("heading", { name: /conversion funnel/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Exclude likely automated" })).toHaveAttribute("aria-pressed", "true");
  });

  test("Q4 drill-downs opened from the default view ask for traffic=human", async ({ page, context }) => {
    const calls = await open(page, context);
    await expect.poll(called(calls, "/api/admin/reports", { traffic: "human" })).toBe(true);

    await page.getByRole("button", { name: /^viewed a product/i }).click();
    await expect.poll(called(calls, "/api/admin/reports/traffic-details", { step: "product", traffic: "human" })).toBe(true);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    await page.getByText(/^Unique Visitors/).first().click();
    await expect.poll(called(calls, "/api/admin/visits", { view: "unique", traffic: "human" })).toBe(true);
  });
});

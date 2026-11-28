import { test, expect } from "@playwright/test";
import fs from "node:fs";

// SC-1: Loyalty & Referral tiles on the Reports page open a detail list
// with From/To dates, rows-per-page (25/50/100), Next/Previous, sorting
// and an "Export CSV" of every filtered row (D2). "Now" tiles are
// snapshots: dates disabled (D4). Email/phone columns only when the
// server says the viewer may see them (D3).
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
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const istDate = (d) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

const REPORT = {
  success: true,
  summary: { totalRevenue: 0, posRevenue: 0, totalOrders: 0, avgOrderValue: 0, totalCustomers: 0, totalVisits: 0, uniqueVisitors: 0, newVisitors: 0, returningVisitors: 0 },
  growth: { revenue: null, orders: null },
  funnel: { visitors: 0, productViewers: 0, cartViewers: 0, checkoutViewers: 0, ordersPlaced: 0 },
  search: { totalSearches: 0, topSearches: [], zeroResultSearches: [] },
  cartAbandonment: { abandonedCount: 0, abandonedValue: 0, reminderSentAwaitingRecovery: 0 },
  loyalty: {
    pointsEarned: 36, pointsRedeemed: 0, pointsExpired: 0, redemptionRate: 0, referralSignups: 0, referralConversions: 0,
    referralPointsPaid: 0, reviewBonusPoints: 0, pointsRefunded: 0, pointsClawedBack: 0, pointsPendingNow: 0, pointsOwedNow: 35,
  },
  salesOverTime: [], ordersByStatus: [], topProducts: [], revenueByCategory: [], visitsOverTime: [], topPages: [], deviceBreakdown: [], locationBreakdown: [],
};

const row = (i) => ({
  id: `tx-${i}`,
  date: new Date(Date.UTC(2026, 10, 10, 6, i)).toISOString(),
  customer: { id: `u-${i}`, name: i === 1 ? "Asha Verma" : `Customer ${i}`, email: `c${i}@example.invalid`, mobile: `98000000${String(i).padStart(2, "0")}` },
  order: { id: `665f00000000000000000${String(100 + i)}` },
  points: i,
  type: "earned",
  source: "order",
  description: "Points for order",
});

async function mockApi(page, { piiAllowed = true, totalRows = 60 } = {}) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    if (url.pathname === "/api/admin/reports/loyalty-details") {
      calls.push(url);
      const metric = url.searchParams.get("metric");
      const snapshot = metric === "pendingNow" || metric === "owedNow";
      const limit = Number(url.searchParams.get("limit") || 25);
      const pageNo = Number(url.searchParams.get("page") || 1);
      const all = Array.from({ length: totalRows }, (_, i) => row(i + 1)).map((r) =>
        piiAllowed ? r : { ...r, customer: { id: r.customer.id, name: r.customer.name } },
      );
      const exporting = url.searchParams.get("export") === "1";
      const rows = exporting ? all : all.slice((pageNo - 1) * limit, pageNo * limit);
      return route.fulfill({
        json: {
          success: true, metric, snapshot, piiAllowed, rows, total: totalRows, page: pageNo, limit,
          totalPages: Math.ceil(totalRows / limit), totalPoints: 36, truncated: false,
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

const openTile = async (page, label) => {
  await page.getByRole("button", { name: new RegExp(label, "i") }).first().click();
  const dialog = page.getByRole("dialog", { name: new RegExp(label, "i") });
  await expect(dialog).toBeVisible();
  return dialog;
};

test.describe("Reports: Loyalty & Referral detail lists (SC-1)", () => {
  test("L1 clicking Points Earned opens its list for the page's date range", async ({ page, context }) => {
    const calls = await mockApi(page);
    await loginAs(context, FULL_ADMIN);
    await page.goto("/admin/reports");

    const dialog = await openTile(page, "Points Earned");
    await expect(dialog.getByRole("row").filter({ hasText: "Asha Verma" })).toHaveCount(1);
    await expect.poll(() => calls.length).toBeGreaterThan(0);
    const first = calls[0];
    expect(first.searchParams.get("metric")).toBe("earned");
    // Default preset is 30 days: today and the 29 days before it (IST).
    const today = new Date();
    expect(first.searchParams.get("endDate")).toBe(istDate(today));
    expect(first.searchParams.get("startDate")).toBe(istDate(new Date(today.getTime() - 29 * 86400000)));
  });

  test("L2 From/To, rows per page and Next are sent to the API", async ({ page, context }) => {
    const calls = await mockApi(page);
    await loginAs(context, FULL_ADMIN);
    await page.goto("/admin/reports");
    const dialog = await openTile(page, "Points Earned");

    await dialog.getByLabel(/^from/i).fill("2026-11-05");
    await dialog.getByLabel(/^to/i).fill("2026-11-20");
    await dialog.getByRole("button", { name: /apply/i }).click();
    await expect.poll(() => calls.some((u) => u.searchParams.get("startDate") === "2026-11-05" && u.searchParams.get("endDate") === "2026-11-20")).toBe(true);

    await dialog.getByLabel(/rows per page/i).selectOption("50");
    await expect.poll(() => calls.some((u) => u.searchParams.get("limit") === "50")).toBe(true);

    await dialog.getByRole("button", { name: /^next/i }).click();
    await expect.poll(() => calls.some((u) => u.searchParams.get("limit") === "50" && u.searchParams.get("page") === "2")).toBe(true);
  });

  test("L3 Export CSV downloads every filtered row, not just the visible page", async ({ page, context }) => {
    const calls = await mockApi(page, { totalRows: 60 });
    await loginAs(context, FULL_ADMIN);
    await page.goto("/admin/reports");
    const dialog = await openTile(page, "Points Earned");
    await expect(dialog.getByRole("row").filter({ hasText: "Asha Verma" })).toHaveCount(1);

    const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /export csv/i }).click()]);
    expect(calls.some((u) => u.searchParams.get("export") === "1")).toBe(true);
    const csv = fs.readFileSync(await download.path(), "utf8").trim().split(/\r?\n/);
    expect(csv).toHaveLength(61); // header + 60 rows
  });

  test("L4 a 'now' tile has no date filter, and Reports-only staff see no email/phone columns", async ({ page, context }) => {
    await mockApi(page, { piiAllowed: false });
    await loginAs(context, REPORTS_ONLY);
    await page.goto("/admin/reports");

    const owed = await openTile(page, "Owed Now");
    await expect(owed.getByText(/snapshot/i).first()).toBeVisible();
    await expect(owed.getByLabel(/^from/i)).toBeDisabled();
    await expect(owed.getByLabel(/^to/i)).toBeDisabled();
    await expect(owed.getByRole("columnheader", { name: /customer/i })).toBeVisible();
    await expect(owed.getByRole("columnheader", { name: /email/i })).toHaveCount(0);
    await expect(owed.getByRole("columnheader", { name: /phone|mobile/i })).toHaveCount(0);
  });
});

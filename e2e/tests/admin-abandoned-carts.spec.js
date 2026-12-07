import { test, expect } from "@playwright/test";

// Reports > Cart Abandonment > View Details: the Abandoned Carts popup
// (owner-approved design 2026-12-07).
//   - Opens with the LATEST abandoned cart on top (the server sends oldest first).
//   - A "Sort by" list in the popup: Latest first (default), Oldest first,
//     Highest value, Lowest value. The choice is not remembered.
//   - The popup's Export CSV, and the Abandoned Carts part of the page's own
//     Export CSV, follow the order shown (the page export is always latest first).
//   - Removing a cart keeps the order.
// Contract used here: popup panel data-testid="abandoned-carts-modal"; each cart
// data-testid="abandoned-cart" with data-cart-id; the list is labelled "Sort by".
//
// API fully mocked inside the browser; every non-GET request is aborted,
// except the one mocked "remove this cart" request.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const DEV_PORTS = new Set(["5173", "5174", "5175"]);

const item = (name) => [{ name, quantity: 1, price: 100 }];
const cart = (id, name, value, abandonedSince) => ({
  _id: id, name, email: null, mobile: null, items: item("Doormat"), value, abandonedSince, reminderSent: false,
});
// The server's own order: oldest first.
const SERVER_ORDER = [
  cart("a1", "Cart A1", 1456, "2026-12-01T16:24:00.000Z"),
  cart("a2", "Cart A2", 1184, "2026-12-02T09:53:00.000Z"),
  cart("a3", "Cart A3", 1170, "2026-12-05T19:08:00.000Z"),
  cart("a5", "Cart A5", 1456, "2026-12-06T10:00:00.000Z"),
  cart("a4", "Cart A4", 765, "2026-12-07T04:54:00.000Z"),
];
const ORDERS = {
  latest: ["a4", "a5", "a3", "a2", "a1"],
  oldest: ["a1", "a2", "a3", "a5", "a4"],
  highest: ["a5", "a1", "a2", "a3", "a4"],
  lowest: ["a4", "a3", "a2", "a5", "a1"],
};
const LABELS = { latest: "Latest first", oldest: "Oldest first", highest: "Highest value", lowest: "Lowest value" };
const NAME = (id) => `Cart ${id.toUpperCase()}`;

const REPORT = {
  success: true,
  summary: { totalRevenue: 0, posRevenue: 0, totalOrders: 0, avgOrderValue: 0, totalCustomers: 3, totalVisits: 100, uniqueVisitors: 40, newVisitors: 30, returningVisitors: 10 },
  growth: { revenue: null, orders: null },
  funnel: { visitors: 40, productViewers: 22, cartViewers: 9, checkoutViewers: 5, ordersPlaced: 0 },
  trafficQuality: { mode: "human", allVisits: 100, allVisitors: 40, likelyAutomatedVisits: 0, likelyAutomatedVisitors: 0, humanVisits: 100, humanVisitors: 40 },
  search: { totalSearches: 0, topSearches: [], zeroResultSearches: [] },
  cartAbandonment: { abandonedCount: 5, abandonedValue: 6031, reminderSentAwaitingRecovery: 0 },
  loyalty: { pointsEarned: 0, pointsRedeemed: 0, pointsExpired: 0, redemptionRate: null, referralSignups: 0, referralConversions: 0, referralPointsPaid: 0 },
  salesOverTime: [], ordersByStatus: [], topProducts: [], revenueByCategory: [], visitsOverTime: [],
  topPages: [], deviceBreakdown: [], locationBreakdown: [],
};

async function mockApi(page) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (isApi && req.method() === "DELETE" && /^\/api\/admin\/abandoned-carts\/[0-9a-z]+$/.test(url.pathname)) {
      calls.push(url);
      return route.fulfill({ json: { success: true } });
    }
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    calls.push(url);
    if (url.pathname === "/api/admin/reports") return route.fulfill({ json: REPORT });
    if (url.pathname === "/api/admin/abandoned-carts") return route.fulfill({ json: { success: true, carts: SERVER_ORDER } });
    return route.fulfill({ json: { success: false } });
  });
  return calls;
}

const openModal = async (page, context) => {
  const calls = await mockApi(page);
  await context.addInitScript((u) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(u));
  }, FULL_ADMIN);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: /conversion funnel/i })).toBeVisible();
  const card = page.locator("div").filter({ has: page.getByRole("heading", { name: /cart abandonment/i }) }).last();
  await card.getByRole("button", { name: "View Details" }).first().click();
  await expect(page.getByTestId("abandoned-carts-modal")).toBeVisible();
  await expect(page.getByTestId("abandoned-cart")).toHaveCount(5);
  return calls;
};

const shownOrder = (page) => page.getByTestId("abandoned-cart").evaluateAll((els) => els.map((el) => el.getAttribute("data-cart-id")));
const sortBox = (page) => page.getByTestId("abandoned-carts-modal").getByLabel("Sort by");

// Names in a CSV downloaded from the popup or the page: the rows under one title.
const csvNames = (text, afterTitle) => {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const start = afterTitle ? lines.findIndex((l) => l.includes(afterTitle)) + 1 : 0;
  const header = lines.findIndex((l, i) => i >= start && l.startsWith("Name,"));
  const names = [];
  for (let i = header + 1; i < lines.length && lines[i].trim() !== ""; i += 1) names.push(lines[i].split(",")[0]);
  return names;
};
const downloadText = async (page, button) => {
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const fs = require("fs");
  return fs.readFileSync(await download.path(), "utf8");
};

test.describe("Reports: Abandoned Carts popup, latest first and sorting", () => {
  test("A1 opens with the latest cart on top and 'Latest first' chosen", async ({ page, context }) => {
    await openModal(page, context);
    expect(await shownOrder(page)).toEqual(ORDERS.latest);
    await expect(sortBox(page)).toHaveValue("latest");
  });

  test("A2 the Sort by list offers the four orders and each one reorders the carts", async ({ page, context }) => {
    await openModal(page, context);
    const labels = await sortBox(page).evaluate((el) => Array.from(el.options, (o) => o.textContent));
    expect(labels).toEqual([LABELS.latest, LABELS.oldest, LABELS.highest, LABELS.lowest]);

    for (const mode of ["oldest", "highest", "lowest", "latest"]) {
      await sortBox(page).selectOption(mode);
      await expect.poll(() => shownOrder(page)).toEqual(ORDERS[mode]);
    }
  });

  test("A3 the popup's Export CSV follows the order on screen", async ({ page, context }) => {
    await openModal(page, context);
    const button = page.getByTestId("abandoned-carts-modal").getByRole("button", { name: "Export CSV" });

    expect(csvNames(await downloadText(page, button))).toEqual(ORDERS.latest.map(NAME));

    await sortBox(page).selectOption("highest");
    await expect.poll(() => shownOrder(page)).toEqual(ORDERS.highest);
    expect(csvNames(await downloadText(page, button))).toEqual(ORDERS.highest.map(NAME));
  });

  test("A4 removing a cart keeps the chosen order", async ({ page, context }) => {
    const calls = await openModal(page, context);
    await sortBox(page).selectOption("lowest");
    await expect.poll(() => shownOrder(page)).toEqual(ORDERS.lowest);
    page.once("dialog", (dialog) => dialog.accept());

    await page.locator('[data-cart-id="a3"]').getByRole("button", { name: "Remove" }).click();

    await expect.poll(() => shownOrder(page)).toEqual(ORDERS.lowest.filter((id) => id !== "a3"));
    await expect(sortBox(page)).toHaveValue("lowest");
    expect(calls.some((u) => u.pathname === "/api/admin/abandoned-carts/a3")).toBe(true);
  });

  test("A5 the choice is not remembered: reopening the popup shows Latest first again", async ({ page, context }) => {
    await openModal(page, context);
    await sortBox(page).selectOption("oldest");
    await expect.poll(() => shownOrder(page)).toEqual(ORDERS.oldest);

    await page.getByTestId("abandoned-carts-modal").getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("abandoned-carts-modal")).toHaveCount(0);
    const card = page.locator("div").filter({ has: page.getByRole("heading", { name: /cart abandonment/i }) }).last();
    await card.getByRole("button", { name: "View Details" }).first().click();

    await expect(page.getByTestId("abandoned-cart")).toHaveCount(5);
    expect(await shownOrder(page)).toEqual(ORDERS.latest);
    await expect(sortBox(page)).toHaveValue("latest");
  });

  test("A6 the Abandoned Carts part of the page's own Export CSV is latest first", async ({ page, context }) => {
    await openModal(page, context);
    await page.getByTestId("abandoned-carts-modal").getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("abandoned-carts-modal")).toHaveCount(0);

    const text = await downloadText(page, page.getByRole("button", { name: "Export CSV" }).first());

    expect(text).toContain("Abandoned Carts (current status)");
    expect(csvNames(text, "Abandoned Carts (current status)")).toEqual(ORDERS.latest.map(NAME));
  });
});

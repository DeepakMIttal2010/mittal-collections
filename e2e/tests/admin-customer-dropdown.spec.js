import { test, expect } from "@playwright/test";

// Communication History: the Customer box shows a list on click (owner-approved
// design 2026-12-07, Option B).
//   - Clicking / focusing the EMPTY Customer box (Email Log and Bell tabs) shows
//     ALL customers (the owner asked for all, not 8; the server caps at 500),
//     asked with GET /api/admin/customer-search?recent=1 (recently emailed
//     first, then A-Z; the server decides), in a scrollable list under the hint
//     "Type 2+ letters of a name or email to search".
//   - One typed letter keeps that list; 2 or more letters search by name or email
//     (q=...) and the hint goes away.
//   - Escape closes the list; clicking the box again opens it. Choosing a customer
//     works as before (chip, shared by both tabs, "Clear customer").
//   - Nothing to show: "No customers yet". Search failed: "Could not search customers".
//
// API fully mocked inside the browser; every non-GET request is aborted.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const HINT = "Type 2+ letters of a name or email to search";

const ASHA = { id: "6b15140000000000000000c1", name: "Asha Verma", email: "asha@example.invalid" };
const BELA = { id: "6b15140000000000000000c2", name: "Bela Roy", email: "bela@example.invalid" };
const CHHAYA = { id: "6b15140000000000000000c3", name: "Chhaya Nobody", email: "chhaya@example.invalid" };
const ALL = [ASHA, BELA, CHHAYA];
const RECENT = [BELA, ASHA, CHHAYA]; // the server's order: recently emailed first
const NOTES = [{ id: "n1", createdAt: "2026-12-05T08:00:00.000Z", type: "loyalty_points", title: "Your loyalty points are ready to use", message: "50 points are now available.", isRead: false, link: "/loyalty-history" }];

async function mockApi(page, { recent = RECENT, recentError = false } = {}) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    calls.push(url);
    const paging = { success: true, page: 1, limit: 25, totalPages: 1 };
    if (url.pathname === "/api/admin/mail-logs") return route.fulfill({ json: { ...paging, items: [], total: 0 } });
    if (url.pathname === "/api/admin/customer-notifications") {
      const found = ALL.find((c) => c.id === url.searchParams.get("customerId")) || ASHA;
      return route.fulfill({ json: { ...paging, customer: found, items: NOTES, total: NOTES.length } });
    }
    if (url.pathname === "/api/admin/customer-search") {
      if (url.searchParams.get("recent") === "1") {
        if (recentError) return route.fulfill({ status: 500, json: { success: false, message: "Search failed" } });
        return route.fulfill({ json: { success: true, items: recent } });
      }
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const id = url.searchParams.get("id");
      const found = id ? ALL.filter((c) => c.id === id) : ALL.filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(q));
      return route.fulfill({ json: { success: true, items: found } });
    }
    return route.fulfill({ json: { success: true } });
  });
  return calls;
}

const open = async (page, context, options) => {
  const calls = await mockApi(page, options);
  await context.addInitScript((u) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(u));
  }, FULL_ADMIN);
  await page.goto("/admin/mail-log");
  await expect(page.getByRole("heading", { name: "Communication History" })).toBeVisible();
  return calls;
};

const box = (page) => page.getByLabel("Customer", { exact: true });
const list = (page) => page.getByRole("listbox", { name: "Customers" });
const shown = async (page) => (await list(page).getByRole("option").allTextContents()).map((text) => text.split(" · ")[0]);
const searchCalls = (calls) => calls.filter((u) => u.pathname === "/api/admin/customer-search");
const chosen = (page) => page.getByTestId("selected-customer");

test.describe("Customer box: a list on click", () => {
  test("D1 clicking the empty Customer box in Email Log lists the customers in the server's order, with the hint", async ({ page, context }) => {
    const calls = await open(page, context);
    await box(page).click();

    await expect(list(page)).toBeVisible();
    expect(await shown(page)).toEqual(["Bela Roy", "Asha Verma", "Chhaya Nobody"]);
    await expect(page.getByText(HINT)).toBeVisible();
    expect(searchCalls(calls).some((u) => u.searchParams.get("recent") === "1")).toBe(true);
  });

  test("D2 choosing from that list selects the customer in both tabs", async ({ page, context }) => {
    const calls = await open(page, context);
    await box(page).click();
    await page.getByRole("option", { name: /Bela Roy/ }).click();

    await expect(chosen(page)).toContainText("Bela Roy");
    await expect(list(page)).toHaveCount(0);
    await page.getByRole("tab", { name: "Customer Bell Notifications" }).click();
    await expect(chosen(page)).toContainText("Bela Roy");
    expect(calls.some((u) => u.pathname === "/api/admin/customer-notifications" && u.searchParams.get("customerId") === BELA.id)).toBe(true);
  });

  test("D3 two or more typed letters search by name or email, and the hint goes away", async ({ page, context }) => {
    const calls = await open(page, context);
    await box(page).click();
    await expect(page.getByText(HINT)).toBeVisible();

    await box(page).fill("as");

    await expect.poll(() => shown(page)).toEqual(["Asha Verma"]);
    await expect(page.getByText(HINT)).toHaveCount(0);
    expect(searchCalls(calls).some((u) => u.searchParams.get("q") === "as")).toBe(true);
  });

  test("D4 one typed letter keeps the list and the hint, and asks for no search", async ({ page, context }) => {
    const calls = await open(page, context);
    await box(page).fill("a");
    await page.waitForTimeout(700);

    await expect(list(page)).toBeVisible();
    expect(await shown(page)).toEqual(["Bela Roy", "Asha Verma", "Chhaya Nobody"]);
    await expect(page.getByText(HINT)).toBeVisible();
    expect(searchCalls(calls).some((u) => u.searchParams.has("q"))).toBe(false);
  });

  test("D5 the Bell tab's Customer box lists customers on click too", async ({ page, context }) => {
    const calls = await open(page, context);
    await page.getByRole("tab", { name: "Customer Bell Notifications" }).click();
    await box(page).click();

    await expect(list(page)).toBeVisible();
    expect(await shown(page)).toEqual(["Bela Roy", "Asha Verma", "Chhaya Nobody"]);
    await expect(page.getByText(HINT)).toBeVisible();
    expect(searchCalls(calls).some((u) => u.searchParams.get("recent") === "1")).toBe(true);
  });

  test("D6 Escape closes the list and clicking the box again opens it", async ({ page, context }) => {
    await open(page, context);
    await box(page).click();
    await expect(list(page)).toBeVisible();

    await box(page).press("Escape");
    await expect(list(page)).toHaveCount(0);

    await box(page).click();
    await expect(list(page)).toBeVisible();
  });

  test("D7 clicking elsewhere on the page closes the list", async ({ page, context }) => {
    await open(page, context);
    await box(page).click();
    await expect(list(page)).toBeVisible();

    await page.getByRole("heading", { name: "Communication History" }).click();

    await expect(list(page)).toHaveCount(0);
  });

  test("D8 after Clear customer, clicking the box lists the customers again", async ({ page, context }) => {
    await open(page, context);
    await box(page).click();
    await page.getByRole("option", { name: /Asha Verma/ }).click();
    await expect(chosen(page)).toContainText("Asha Verma");

    await page.getByRole("button", { name: "Clear customer" }).click();
    await box(page).click();

    await expect(list(page)).toBeVisible();
    expect(await shown(page)).toEqual(["Bela Roy", "Asha Verma", "Chhaya Nobody"]);
  });

  test("D9 no customers yet says so", async ({ page, context }) => {
    await open(page, context, { recent: [] });
    await box(page).click();

    await expect(page.getByText("No customers yet")).toBeVisible();
    await expect(list(page)).toHaveCount(0); // (not getByRole("option"): the page's selects have options too)
  });

  test("D10 a failed list says so and the page still works", async ({ page, context }) => {
    await open(page, context, { recentError: true });
    await box(page).click();

    await expect(page.getByRole("alert")).toContainText("Could not search customers");
    await expect(page.getByRole("tab", { name: "Customer Bell Notifications" })).toBeVisible();
  });
});

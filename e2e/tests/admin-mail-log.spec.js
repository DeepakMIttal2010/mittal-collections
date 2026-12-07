import { test, expect } from "@playwright/test";

// A2 Communication History, screen (owner-approved design 2026-12-06).
//   /admin/mail-log, "Communication History" under Customers, Full Admin only.
//   Two separate tabs: "Email Log" and "Customer Bell Notifications".
//   Status shown as "Sent / Accepted", "Failed", "Skipped" -- never "Delivered".
//   A skipped row says why in plain words; admin copies are hidden by default.
//   Bell tab: pick a customer first; read-only (no mark-read / delete).
//   The customer's own page has a "Communication History" section that asks
//   the same API with ?customerId=; restricted staff get neither.
// UI follow-up (owner-approved design 2026-12-07, tests M5 and M8-M15):
//   - Both tabs use one customer picker: type 2+ letters, suggestions (a
//     listbox of options "name . email") come from GET /api/admin/customer-search
//     (the Bell tab no longer downloads the whole customer list).
//   - The chosen customer is kept for the whole page: choosing in one tab
//     shows it in the other; "Clear customer" clears it in both. In the Email
//     Log tab, text that is not picked from the suggestions still works as a
//     free-text filter (guest and owner addresses are not customers).
//   - "Open full history" on a customer's page goes to ?customerId=<id>, and
//     both tabs open with that customer chosen.
//   - The intro says email history is available from 6 December 2026.
//
// API fully mocked inside the browser; every non-GET request is aborted.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const STAFF = {
  _id: "staff-1", name: "E2E Staff", email: "e2e-staff@example.invalid", role: "admin",
  adminRole: { _id: "role-1", name: "Staff", permissions: ["dashboard", "customers", "orders"], writeAccess: [] },
};
const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const CUSTOMER = { _id: "6b15140000000000000000c1", name: "Asha Verma", email: "asha@example.invalid" };

const ROWS = [
  { id: "r1", createdAt: "2026-12-06T05:00:00.000Z", customer: { id: CUSTOMER._id, name: CUSTOMER.name, email: CUSTOMER.email }, recipient: CUSTOMER.email, audience: "customer", type: "order_status", subject: "Your order is on the way", order: { id: "6b15140000000000000000a1", ref: "000000A1" }, status: "accepted", reasonCode: null, notice: null, failureReason: null },
  { id: "r2", createdAt: "2026-12-06T04:00:00.000Z", customer: { id: CUSTOMER._id, name: CUSTOMER.name, email: CUSTOMER.email }, recipient: CUSTOMER.email, audience: "customer", type: "otp", subject: "Your sign-in code", order: null, status: "failed", reasonCode: null, notice: null, failureReason: "HTTP 429: slow down" },
  { id: "r3", createdAt: "2026-12-05T10:00:00.000Z", customer: { id: CUSTOMER._id, name: CUSTOMER.name, email: CUSTOMER.email }, recipient: CUSTOMER.email, audience: "customer", type: "review_request", subject: "", order: { id: "6b15140000000000000000a2", ref: "000000A2" }, status: "skipped", reasonCode: "OPTED_OUT", notice: "request", failureReason: null },
  { id: "r4", createdAt: "2026-12-05T09:00:00.000Z", customer: { id: CUSTOMER._id, name: CUSTOMER.name, email: CUSTOMER.email }, recipient: null, audience: "customer", type: "loyalty_expiry", subject: "", order: null, status: "skipped", reasonCode: "NO_EMAIL", notice: null, failureReason: null },
];
const NOTES = [
  { id: "n1", createdAt: "2026-12-05T08:00:00.000Z", type: "loyalty_points", title: "Your loyalty points are ready to use", message: "50 points are now available.", isRead: false, link: "/loyalty-history" },
];

async function mockApi(page) {
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    calls.push(url);
    const paging = { success: true, page: 1, limit: 25, totalPages: 1 };
    if (url.pathname === "/api/admin/mail-logs") return route.fulfill({ json: { ...paging, items: ROWS, total: ROWS.length } });
    if (url.pathname === "/api/admin/customer-notifications") {
      return route.fulfill({ json: { ...paging, customer: { id: CUSTOMER._id, name: CUSTOMER.name, email: CUSTOMER.email }, items: NOTES, total: NOTES.length } });
    }
    if (url.pathname === "/api/admin/customer-search") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const id = url.searchParams.get("id");
      if (q === "boom") return route.fulfill({ status: 500, json: { success: false, message: "Search failed" } });
      if (q === "slow") await new Promise((resolve) => setTimeout(resolve, 1500));
      const found = id ? [CUSTOMER].filter((c) => c._id === id) : [CUSTOMER].filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(q));
      return route.fulfill({ json: { success: true, items: found.map((c) => ({ id: c._id, name: c.name, email: c.email })) } });
    }
    if (url.pathname === "/api/admin/customers") return route.fulfill({ json: { success: true, customers: [CUSTOMER], total: 1, page: 1, totalPages: 1 } });
    if (url.pathname === `/api/admin/customers/${CUSTOMER._id}`) {
      return route.fulfill({ json: { success: true, customer: CUSTOMER, orders: [], totalOrders: 0, totalSpent: 0, loyaltyTransactions: [], loyaltySummary: null, wishlistItems: [], cartItems: [], recentVisits: [], viewedAnyProduct: false } });
    }
    return route.fulfill({ json: { success: true } });
  });
  return calls;
}

const as = async (page, context, user, path) => {
  const calls = await mockApi(page);
  await context.addInitScript((u) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(u));
  }, user);
  await page.goto(path);
  return calls;
};

const mailLogCalls = (calls) => calls.filter((u) => u.pathname === "/api/admin/mail-logs");

test.describe("Communication History: access", () => {
  test("M1 a Full Admin sees the menu item under Customers and opens the page", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/customers");
    const link = page.getByRole("link", { name: "Communication History" });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/admin\/mail-log$/);
    await expect(page.getByRole("heading", { name: "Communication History" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Email Log" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Customer Bell Notifications" })).toBeVisible();
  });

  test("M2 restricted staff get no menu item, and the address typed by hand shows no data and asks no mail-log API", async ({ page, context }) => {
    const calls = await as(page, context, STAFF, "/admin/mail-log");
    await expect(page.getByText(CUSTOMER.email)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Communication History" })).toHaveCount(0);
    expect(mailLogCalls(calls)).toHaveLength(0);
  });
});

test.describe("Communication History: Email Log tab", () => {
  test("M3 statuses read Sent / Accepted, Failed and Skipped -- never Delivered -- and a skipped row says why", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const rows = page.getByRole("table");
    await expect(rows.getByText("Sent / Accepted").first()).toBeVisible();
    await expect(rows.getByText("Failed").first()).toBeVisible();
    await expect(rows.getByText("Skipped").first()).toBeVisible();
    await expect(page.getByText(/delivered|bounced/i)).toHaveCount(0);
    await expect(page.getByText("Customer turned off reminder emails")).toBeVisible();
    await expect(page.getByText("No email address on file")).toBeVisible();
    await expect(page.getByText("HTTP 429: slow down")).toBeVisible();
    // a customer with no address still shows who it was for
    await expect(page.getByText("No email address").first()).toBeVisible();
  });

  test("M4 filters are sent to the server, admin copies stay hidden by default, and Export CSV follows the filters", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await expect(page.getByText("Your order is on the way")).toBeVisible();
    expect(mailLogCalls(calls).every((u) => !u.searchParams.has("audience") || u.searchParams.get("audience") === "customer")).toBe(true);

    await page.getByLabel("Status").selectOption("skipped");
    await page.getByLabel("Customer", { exact: true }).fill("asha");
    await expect
      .poll(() => mailLogCalls(calls).some((u) => u.searchParams.get("status") === "skipped" && u.searchParams.get("customer") === "asha"))
      .toBe(true);

    // (read through the select itself: chaining .locator("option") from a label
    // locator crashes the page in Playwright's Firefox)
    const limits = await page.getByLabel("Rows per page").evaluate((el) => Array.from(el.options, (o) => o.textContent));
    expect(limits).toEqual(["25", "50", "100"]);

    // The file needs the login header, so Export CSV is a button that fetches it.
    await page.getByRole("button", { name: /export csv/i }).click();
    await expect
      .poll(() => calls.some((u) => u.pathname === "/api/admin/mail-logs/export" && u.searchParams.get("status") === "skipped" && u.searchParams.get("customer") === "asha"))
      .toBe(true);
  });
});

test.describe("Communication History: bell notifications tab", () => {
  test("M5 a customer is picked first; the list is read-only and separate from emails", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByRole("tab", { name: "Customer Bell Notifications" }).click();
    await expect(page.getByText(/choose a customer/i)).toBeVisible();
    expect(calls.filter((u) => u.pathname === "/api/admin/customer-notifications")).toHaveLength(0);

    await page.getByLabel("Customer", { exact: true }).fill("asha");
    await page.getByRole("option", { name: new RegExp(CUSTOMER.name) }).click();

    // the whole customer list is no longer downloaded just to find one customer
    expect(calls.filter((u) => u.pathname === "/api/admin/customers")).toHaveLength(0);
    await expect(page.getByText("Your loyalty points are ready to use")).toBeVisible();
    await expect(page.getByText("Unread")).toBeVisible();
    expect(calls.some((u) => u.pathname === "/api/admin/customer-notifications" && u.searchParams.get("customerId") === CUSTOMER._id)).toBe(true);
    await expect(page.getByTestId("mail-log-page").getByRole("button", { name: /mark|delete|remove/i })).toHaveCount(0);
    // the email rows are not mixed into this tab
    await expect(page.getByText("Your order is on the way")).toHaveCount(0);
  });
});

test.describe("Communication History: on the customer's own page", () => {
  test("M6 a Full Admin sees the section for that customer only; restricted staff do not", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, `/admin/customers/${CUSTOMER._id}`);
    await expect(page.getByRole("heading", { name: "Communication History" })).toBeVisible();
    expect(mailLogCalls(calls).some((u) => u.searchParams.get("customerId") === CUSTOMER._id)).toBe(true);
  });

  test("M7 restricted staff do not see the section and no mail-log request is made", async ({ page, context }) => {
    const calls = await as(page, context, STAFF, `/admin/customers/${CUSTOMER._id}`);
    await expect(page.getByText(CUSTOMER.name).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Communication History" })).toHaveCount(0);
    expect(mailLogCalls(calls)).toHaveLength(0);
  });
});

// ---- UI follow-up (2026-12-07) ----
const chosen = (page) => page.getByTestId("selected-customer");
const pick = async (page, text = "asha") => {
  await page.getByLabel("Customer", { exact: true }).fill(text);
  await page.getByRole("option", { name: new RegExp(CUSTOMER.name) }).click();
};
const searchCalls = (calls) => calls.filter((u) => u.pathname === "/api/admin/customer-search");

test.describe("Communication History: one customer picker for both tabs", () => {
  test("M8 the intro says since when the history exists", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await expect(page.getByText("Email history is available from 6 December 2026")).toBeVisible();
    await expect(page.getByText(/start from the day this page went live/i)).toHaveCount(0);
  });

  test("M9 Email Log: suggestions appear after 2 letters, picking one filters by that customer, Clear removes it", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await expect(page.getByText("Your order is on the way")).toBeVisible();

    await page.getByLabel("Customer", { exact: true }).fill("a");
    await page.waitForTimeout(700);
    // one letter is not searched (the box only lists customers now, no q=)
    expect(searchCalls(calls).some((u) => u.searchParams.has("q"))).toBe(false);

    await page.getByLabel("Customer", { exact: true }).fill("as");
    await expect(page.getByRole("option", { name: new RegExp(CUSTOMER.name) })).toBeVisible();
    await page.getByRole("option", { name: new RegExp(CUSTOMER.name) }).click();

    await expect(chosen(page)).toContainText(CUSTOMER.name);
    await expect
      .poll(() => mailLogCalls(calls).some((u) => u.searchParams.get("customerId") === CUSTOMER._id && !u.searchParams.has("customer")))
      .toBe(true);

    await page.getByRole("button", { name: "Clear customer" }).click();
    await expect(chosen(page)).toHaveCount(0);
    await expect(page.getByLabel("Customer", { exact: true })).toBeVisible();
  });

  test("M10 choosing a customer in Email Log shows the same customer in the Bell tab", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await pick(page);
    await expect(chosen(page)).toContainText(CUSTOMER.name);

    await page.getByRole("tab", { name: "Customer Bell Notifications" }).click();

    await expect(chosen(page)).toContainText(CUSTOMER.name);
    await expect(page.getByText("Your loyalty points are ready to use")).toBeVisible();
    expect(calls.some((u) => u.pathname === "/api/admin/customer-notifications" && u.searchParams.get("customerId") === CUSTOMER._id)).toBe(true);
  });

  test("M11 choosing a customer in the Bell tab shows the same customer in Email Log", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByRole("tab", { name: "Customer Bell Notifications" }).click();
    await pick(page);
    await expect(chosen(page)).toContainText(CUSTOMER.name);

    await page.getByRole("tab", { name: "Email Log" }).click();

    await expect(chosen(page)).toContainText(CUSTOMER.name);
    await expect
      .poll(() => mailLogCalls(calls).some((u) => u.searchParams.get("customerId") === CUSTOMER._id))
      .toBe(true);
  });

  test("M12 Clear in one tab clears the customer in both", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await pick(page);
    await page.getByRole("tab", { name: "Customer Bell Notifications" }).click();
    await expect(chosen(page)).toContainText(CUSTOMER.name);

    await page.getByRole("button", { name: "Clear customer" }).click();
    await expect(chosen(page)).toHaveCount(0);
    await expect(page.getByText(/choose a customer/i)).toBeVisible();

    await page.getByRole("tab", { name: "Email Log" }).click();
    await expect(chosen(page)).toHaveCount(0);
    await expect(page.getByLabel("Customer", { exact: true })).toBeVisible();
  });

  test("M13 'Open full history' on a customer's page opens with that customer chosen in both tabs", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, `/admin/customers/${CUSTOMER._id}`);
    await expect(page.getByRole("heading", { name: "Communication History" })).toBeVisible();

    await page.getByRole("link", { name: "Open full history" }).click();

    await expect(page).toHaveURL(new RegExp(`/admin/mail-log\\?customerId=${CUSTOMER._id}`));
    await expect(chosen(page)).toContainText(CUSTOMER.name);
    expect(searchCalls(calls).some((u) => u.searchParams.get("id") === CUSTOMER._id)).toBe(true);

    await page.getByRole("tab", { name: "Customer Bell Notifications" }).click();
    await expect(chosen(page)).toContainText(CUSTOMER.name);
    await expect(page.getByText("Your loyalty points are ready to use")).toBeVisible();
  });

  test("M14 text that is not a registered customer still works as a free-text filter in Email Log", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByLabel("Customer", { exact: true }).fill("stranger@example.invalid");
    await expect(page.getByRole("listbox", { name: "Customers" })).toHaveCount(0);
    await expect
      .poll(() => mailLogCalls(calls).some((u) => u.searchParams.get("customer") === "stranger@example.invalid" && !u.searchParams.has("customerId")))
      .toBe(true);
  });

  test("M16 Escape closes the suggestions", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByLabel("Customer", { exact: true }).fill("asha");
    await expect(page.getByRole("option", { name: new RegExp(CUSTOMER.name) })).toBeVisible();

    await page.getByLabel("Customer", { exact: true }).press("Escape");

    await expect(page.getByRole("listbox", { name: "Customers" })).toHaveCount(0);
    await expect(chosen(page)).toHaveCount(0);
  });

  test("M17 no match says so: 'No customer found'", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByLabel("Customer", { exact: true }).fill("zzzz");
    await expect(page.getByText("No customer found")).toBeVisible();
    await expect(page.getByRole("listbox", { name: "Customers" })).toHaveCount(0);
  });

  test("M18 a failed search says so and the page still works", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByLabel("Customer", { exact: true }).fill("boom");
    await expect(page.getByRole("alert")).toContainText("Could not search customers");
    await expect(page.getByText("Your order is on the way")).toBeVisible();
  });

  test("M19 a slow search shows 'Searching…' and then the suggestions", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByLabel("Customer", { exact: true }).fill("slow");
    await expect(page.getByRole("status")).toContainText("Searching");
    await expect(page.getByText("No customer found")).toBeVisible({ timeout: 6000 });
  });

  test("M15 suggestions can be used from the keyboard", async ({ page, context }) => {
    const calls = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByLabel("Customer", { exact: true }).fill("asha");
    await expect(page.getByRole("option", { name: new RegExp(CUSTOMER.name) })).toBeVisible();
    await page.getByLabel("Customer", { exact: true }).press("ArrowDown");
    await page.getByLabel("Customer", { exact: true }).press("Enter");

    await expect(chosen(page)).toContainText(CUSTOMER.name);
    await expect
      .poll(() => mailLogCalls(calls).some((u) => u.searchParams.get("customerId") === CUSTOMER._id))
      .toBe(true);
  });
});

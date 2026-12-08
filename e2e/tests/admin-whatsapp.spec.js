import { test, expect } from "@playwright/test";

// WhatsApp click-to-chat next to each email (owner-approved design 2026-12-07).
//   - Email Log rows and the "Communication History" section of a customer's
//     page get a "WhatsApp" link: it opens https://wa.me/<number>?text=<message>
//     in a new tab; the admin reads, edits and presses Send in WhatsApp.
//     NOTHING is sent by the site (no API, no automation, no write request).
//   - Language switch "हिं" / "EN" (a group named "WhatsApp message language",
//     buttons with aria-pressed). Each row starts in the customer's own
//     language; choosing one switches every row's message.
//   - A row with no button: otp, admin_* types, the owner's own copy, a
//     customer with no usable mobile, opted-out / nothing-to-ask skips -- the
//     "WhatsApp" control is shown disabled (a button, not a link).
//   - A skipped NO_EMAIL row keeps a working link (WhatsApp is then the only
//     way to reach the customer).
//   - Full Admin only; the mobile number is only inside the link, never shown
//     as text; the message never holds a password / OTP / reset link / token.
//
// API fully mocked inside the browser; every non-GET request is aborted.

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const STAFF = {
  _id: "staff-1", name: "E2E Staff", email: "e2e-staff@example.invalid", role: "admin",
  adminRole: { _id: "role-1", name: "Staff", permissions: ["dashboard", "customers", "orders"], writeAccess: [] },
};
const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const CUSTOMER = { _id: "6b15140000000000000000c1", name: "Asha Verma", email: "asha@example.invalid" };
const CUST = { id: CUSTOMER._id, name: CUSTOMER.name, email: CUSTOMER.email };
const PHONE = "919876543210";
const WA = { phone: PHONE, language: "hi" };

const base = { audience: "customer", customer: CUST, recipient: CUSTOMER.email, status: "accepted", reasonCode: null, notice: null, failureReason: null, whatsapp: WA };
const ROWS = [
  { ...base, id: "r1", createdAt: "2026-12-06T07:00:00.000Z", type: "order_status", subject: "Your order is on the way", order: { id: "6b15140000000000000000a1", ref: "000000A1" } },
  { ...base, id: "r2", createdAt: "2026-12-06T06:00:00.000Z", type: "otp", subject: "Your sign-in code", order: null, status: "failed", failureReason: "HTTP 429: slow down" },
  { ...base, id: "r3", createdAt: "2026-12-06T05:00:00.000Z", type: "review_request", subject: "", order: { id: "6b15140000000000000000a2", ref: "000000A2" }, status: "skipped", reasonCode: "OPTED_OUT", notice: "request" },
  { ...base, id: "r4", createdAt: "2026-12-06T04:00:00.000Z", type: "loyalty_expiry", subject: "", order: null, recipient: null, status: "skipped", reasonCode: "NO_EMAIL" },
  { ...base, id: "r5", createdAt: "2026-12-06T03:00:00.000Z", type: "admin_review_copy", subject: "Owner copy", order: null, audience: "admin", recipient: "owner@example.invalid", whatsapp: null },
  { ...base, id: "r6", createdAt: "2026-12-06T02:00:00.000Z", type: "payment_reminder", subject: "Complete your payment", order: { id: "6b15140000000000000000a3", ref: "000000A3" }, whatsapp: null },
  { ...base, id: "r7", createdAt: "2026-12-06T01:00:00.000Z", type: "welcome", subject: "Welcome to Mittal Collections", order: null, whatsapp: { phone: PHONE, language: "en" } },
];

async function mockApi(page, rows = ROWS) {
  const calls = [];
  const outside = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (/whatsapp\.com$|wa\.me$/.test(url.hostname)) {
      outside.push(url);
      return route.abort();
    }
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (req.method() !== "GET") return route.abort();
    if (!isApi) return route.continue();
    calls.push(url);
    const paging = { success: true, page: 1, limit: 25, totalPages: 1 };
    if (url.pathname === "/api/admin/mail-logs") return route.fulfill({ json: { ...paging, items: rows, total: rows.length } });
    if (url.pathname === "/api/admin/customer-search") return route.fulfill({ json: { success: true, items: [CUST] } });
    if (url.pathname === `/api/admin/customers/${CUSTOMER._id}`) {
      return route.fulfill({ json: { success: true, customer: { ...CUSTOMER, mobile: "9876543210" }, orders: [], totalOrders: 0, totalSpent: 0, loyaltyTransactions: [], loyaltySummary: null, wishlistItems: [], cartItems: [], recentVisits: [], viewedAnyProduct: false } });
    }
    return route.fulfill({ json: { success: true } });
  });
  return { calls, outside };
}

const as = async (page, context, user, path, rows) => {
  const seen = await mockApi(page, rows);
  await context.addInitScript((u) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(u));
  }, user);
  await page.goto(path);
  return seen;
};

// the table row that shows this subject / type
const rowOf = (page, text) => page.getByRole("row").filter({ hasText: text });
const waLink = (row) => row.getByRole("link", { name: /whatsapp/i });
const waOff = (row) => row.getByRole("button", { name: /whatsapp/i });
const textOf = async (link) => new URL(await link.getAttribute("href")).searchParams.get("text");

test.describe("WhatsApp click-to-chat: Email Log", () => {
  test("W-E1 a drafted email row has a WhatsApp link to wa.me with the customer's number, opening in a new tab safely", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const link = waLink(rowOf(page, "Your order is on the way"));
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href).toMatch(new RegExp(`^https://wa\\.me/${PHONE}\\?text=`));
    await expect(link).toHaveAttribute("target", "_blank");
    expect(await link.getAttribute("rel")).toMatch(/noopener/);
    expect(await link.getAttribute("rel")).toMatch(/noreferrer/);
  });

  test("W-E2 the message uses the customer's language, name and the short order ref -- no secrets", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const text = await textOf(waLink(rowOf(page, "Your order is on the way")));
    expect(text).toContain("Asha Verma जी");
    expect(text).toContain("000000A1");
    expect(text).toContain("Mittal Collections");
    expect(text).not.toMatch(/asha@example|9876543210|reset|token|password=|otp=/i);
    expect(text).not.toMatch(/\b\d{4,8}\b/);
  });

  test("W-E3 an English customer's row opens an English message", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const text = await textOf(waLink(rowOf(page, "Welcome to Mittal Collections")));
    expect(text).toMatch(/Hello Asha Verma|Hi Asha Verma|Dear Asha Verma/);
    expect(text).not.toContain("जी");
  });

  test("W-E4 the हिं / EN switch changes every row's message and shows which is chosen", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const group = page.getByRole("group", { name: /whatsapp message language/i });
    await expect(group).toBeVisible();
    const hi = group.getByRole("button", { name: "हिं" });
    const en = group.getByRole("button", { name: "EN" });

    await en.click();
    await expect(en).toHaveAttribute("aria-pressed", "true");
    await expect(hi).toHaveAttribute("aria-pressed", "false");
    expect(await textOf(waLink(rowOf(page, "Your order is on the way")))).toMatch(/Hello Asha Verma|Hi Asha Verma|Dear Asha Verma/);

    await hi.click();
    expect(await textOf(waLink(rowOf(page, "Welcome to Mittal Collections")))).toContain("Asha Verma जी");
    expect(await textOf(waLink(rowOf(page, "Your order is on the way")))).toContain("Asha Verma जी");
  });

  test("W-E5 otp, the owner's copy and a customer with no usable mobile get a disabled WhatsApp button, not a link", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    for (const subject of ["Your sign-in code", "Owner copy", "Complete your payment"]) {
      const row = rowOf(page, subject);
      await expect(waOff(row), subject).toBeDisabled();
      await expect(waLink(row), subject).toHaveCount(0);
    }
  });

  test("W-E6 a skipped row for an opted-out customer has no working link", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const row = rowOf(page, "Customer turned off reminder emails");
    await expect(waOff(row)).toBeDisabled();
    await expect(waLink(row)).toHaveCount(0);
  });

  test("W-E7 a skipped NO_EMAIL row keeps a working link: WhatsApp is the only way to reach them", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const row = rowOf(page, "No email address on file");
    await expect(waLink(row)).toBeVisible();
    expect(await waLink(row).getAttribute("href")).toMatch(new RegExp(`^https://wa\\.me/${PHONE}\\?text=`));
  });

  test("W-E8 the number is never shown as text anywhere on the page", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await expect(page.getByText("Your order is on the way")).toBeVisible();
    const body = await page.locator("body").innerText();
    expect(body).not.toMatch(/9876543210|919876543210/);
  });

  test("W-E9 the picker suggestions do not show a mobile number", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log");
    await page.getByLabel("Customer", { exact: true }).fill("asha");
    const option = page.getByRole("option", { name: new RegExp(CUSTOMER.name) });
    await expect(option).toBeVisible();
    expect(await option.innerText()).not.toMatch(/9876543210/);
  });

  test("W-E10 the page never contacts WhatsApp itself and makes no write request: opening the link is the admin's click", async ({ page, context }) => {
    const seen = await as(page, context, FULL_ADMIN, "/admin/mail-log");
    const writes = [];
    page.on("request", (r) => {
      // (the admin layout's own device-marker POST to /api/analytics/ exists
      // without this feature and is aborted by the mock; it is not WhatsApp)
      if (r.method() !== "GET" && !new URL(r.url()).pathname.startsWith("/api/analytics/")) writes.push(`${r.method()} ${r.url()}`);
    });
    await expect(page.getByText("Your order is on the way")).toBeVisible();
    await page.getByRole("group", { name: /whatsapp message language/i }).getByRole("button", { name: "EN" }).click();
    expect(seen.outside).toHaveLength(0);
    expect(writes).toEqual([]);
  });
});

// Step 3 gap closure (owner-approved 2026-12-08, tests only)
test.describe("WhatsApp click-to-chat: the language switch", () => {
  test("W-E14 with no emails the हिं / EN switch is not shown", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log", []);
    await expect(page.getByText("No emails for these filters.")).toBeVisible();
    await expect(page.getByRole("group", { name: /whatsapp message language/i })).toHaveCount(0);
  });

  test("W-E15 with only rows that can have no WhatsApp message (otp, owner's copy) the switch is not shown", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, "/admin/mail-log", ROWS.filter((r) => r.id === "r2" || r.id === "r5"));
    await expect(page.getByText("Your sign-in code")).toBeVisible();
    await expect(page.getByRole("group", { name: /whatsapp message language/i })).toHaveCount(0);
  });
});

test.describe("WhatsApp click-to-chat: a customer's own page", () => {
  test("W-E11 the Communication History section on the customer's page has the same WhatsApp link", async ({ page, context }) => {
    await as(page, context, FULL_ADMIN, `/admin/customers/${CUSTOMER._id}`);
    await expect(page.getByRole("heading", { name: "Communication History" })).toBeVisible();
    const link = waLink(rowOf(page, "Your order is on the way"));
    await expect(link).toBeVisible();
    expect(await link.getAttribute("href")).toMatch(new RegExp(`^https://wa\\.me/${PHONE}\\?text=`));
    await expect(waOff(rowOf(page, "Your sign-in code"))).toBeDisabled();
  });

  test("W-E12 restricted staff see no WhatsApp control at all", async ({ page, context }) => {
    await as(page, context, STAFF, `/admin/customers/${CUSTOMER._id}`);
    await expect(page.getByText(CUSTOMER.name).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /whatsapp/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /whatsapp/i })).toHaveCount(0);
  });

  test("W-E13 restricted staff on the Communication History page see no data and no WhatsApp control", async ({ page, context }) => {
    await as(page, context, STAFF, "/admin/mail-log");
    await expect(page.getByText(CUSTOMER.email)).toHaveCount(0);
    await expect(page.getByRole("link", { name: /whatsapp/i })).toHaveCount(0);
  });
});

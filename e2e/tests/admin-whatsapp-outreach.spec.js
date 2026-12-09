import { test, expect } from "@playwright/test";

// WhatsApp outreach (owner-approved design v2, 2026-12-09).
//   Abandoned Carts popup (Reports > Cart Abandonment > View Details):
//     each cart gets a "WhatsApp" link (wa.me, new tab, noopener noreferrer) only
//     for a logged-in customer with a usable mobile who has not turned reminders
//     off; otherwise a disabled "WhatsApp" button. A cart whose reminder email was
//     already sent keeps its link and shows the "Reminder sent" badge. Sort and
//     Remove work as before. The message names the first item (+N more) and the
//     value, and holds NO link at all (no /cart).
//   Customers page: two filters, "No purchase yet" (no non-cancelled order) and
//     "Valid mobile"; a "Had a cancelled order" badge; a WhatsApp link only for a
//     customer with a number, reminders on and NO purchase yet. Searching must
//     not break for a customer with no mobile (a Google sign-up).
//   Full Admin only: restricted staff see no WhatsApp control and no "Valid
//   mobile" filter. Nothing is sent by the site; no write request is made.
//
// API fully mocked inside the browser; every non-GET request is aborted
// (except the one mocked "remove this cart" request).

const FULL_ADMIN = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const STAFF = {
  _id: "staff-1", name: "E2E Staff", email: "e2e-staff@example.invalid", role: "admin",
  adminRole: { _id: "role-1", name: "Staff", permissions: ["dashboard", "customers", "reports", "orders"], writeAccess: [] },
};
const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const wa = (phone, language) => ({ phone, language });

const BLANKET = "Beige Giraffe Mink Blanket";
const mkCart = (id, name, over = {}) => ({
  _id: id, name, email: "buyer@example.invalid", mobile: "9876543210",
  items: [{ name: BLANKET, quantity: 1, price: 1600 }, { name: "Sparsh Dohar", quantity: 2, price: 765 }],
  value: 3130, abandonedSince: "2026-12-05T10:00:00.000Z", reminderSent: false, reminderEmailsOptOut: false,
  whatsapp: wa("919876543210", "hi"), ...over,
});
const CARTS = [
  mkCart("k1", "Asha Verma", { abandonedSince: "2026-12-08T10:00:00.000Z" }),
  mkCart("k2", "Guest (not logged in)", { email: null, mobile: null, whatsapp: null, abandonedSince: "2026-12-07T10:00:00.000Z" }),
  mkCart("k3", "No Mobile Buyer", { mobile: null, whatsapp: null, abandonedSince: "2026-12-06T10:00:00.000Z" }),
  mkCart("k4", "Opted Out Buyer", { reminderEmailsOptOut: true, abandonedSince: "2026-12-05T10:00:00.000Z" }),
  mkCart("k5", "Reminded Buyer", { reminderSent: true, whatsapp: wa("919876500005", "en"), abandonedSince: "2026-12-04T10:00:00.000Z" }),
];

const cust = (id, name, over = {}) => ({
  _id: id, name, email: `${id}@example.invalid`, mobile: "9876543210", role: "user", isBlocked: false,
  createdAt: "2026-11-20T10:00:00.000Z", totalOrders: 0, totalSpent: 0, activeOrders: 0, cancelledOrders: 0,
  reminderEmailsOptOut: false, whatsapp: wa("919876543210", "en"), ...over,
});
const CUSTOMERS = [
  cust("cu1", "Asha Verma"),
  cust("cu2", "Bela Shah", { mobile: "9876500000", totalOrders: 2, totalSpent: 2400, activeOrders: 2, whatsapp: wa("919876500000", "en") }),
  cust("cu3", "Chitra Rao", { mobile: "12345", whatsapp: null }),
  (() => { const c = cust("cu4", "Dev Google", { whatsapp: null }); delete c.mobile; return c; })(),
  cust("cu5", "Esha Cancelled", { mobile: "9876500005", totalOrders: 1, totalSpent: 900, cancelledOrders: 1, whatsapp: wa("919876500005", "hi") }),
  cust("cu6", "Farah OptOut", { mobile: "9876500006", reminderEmailsOptOut: true, whatsapp: wa("919876500006", "en") }),
];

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
  const writes = [];
  const outside = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (/whatsapp\.com$|wa\.me$/.test(url.hostname)) {
      outside.push(url);
      return route.abort();
    }
    const isApi = url.pathname.startsWith("/api/") && !DEV_PORTS.has(url.port);
    if (isApi && req.method() === "DELETE" && /^\/api\/admin\/abandoned-carts\/[0-9a-z]+$/.test(url.pathname)) {
      calls.push(url);
      writes.push(`${req.method()} ${url.pathname}`);
      return route.fulfill({ json: { success: true } });
    }
    if (req.method() !== "GET") {
      // (the admin layout's own device-marker POST to /api/analytics/ exists
      // without this feature and is aborted; it is not WhatsApp)
      if (!url.pathname.startsWith("/api/analytics/")) writes.push(`${req.method()} ${url.pathname}`);
      return route.abort();
    }
    if (!isApi) return route.continue();
    calls.push(url);
    if (url.pathname === "/api/admin/reports") return route.fulfill({ json: REPORT });
    if (url.pathname === "/api/admin/abandoned-carts") return route.fulfill({ json: { success: true, carts: CARTS } });
    if (url.pathname === "/api/admin/customers") return route.fulfill({ json: { success: true, customers: CUSTOMERS } });
    return route.fulfill({ json: { success: false } });
  });
  return { calls, writes, outside };
}

const login = async (page, context, user) => {
  const seen = await mockApi(page);
  await context.addInitScript((u) => {
    localStorage.setItem("adminToken", "e2e-mock-token");
    localStorage.setItem("adminUser", JSON.stringify(u));
  }, user);
  return seen;
};

const openPopup = async (page, context, user = FULL_ADMIN) => {
  const seen = await login(page, context, user);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: /conversion funnel/i })).toBeVisible();
  const card = page.locator("div").filter({ has: page.getByRole("heading", { name: /cart abandonment/i }) }).last();
  await card.getByRole("button", { name: "View Details" }).first().click();
  await expect(page.getByTestId("abandoned-carts-modal")).toBeVisible();
  await expect(page.getByTestId("abandoned-cart")).toHaveCount(5);
  return seen;
};

const cartBox = (page, id) => page.locator(`[data-cart-id="${id}"]`);
const waLink = (box) => box.getByRole("link", { name: /whatsapp/i });
const waOff = (box) => box.getByRole("button", { name: /whatsapp/i });
const textOf = async (link) => new URL(await link.getAttribute("href")).searchParams.get("text");

test.describe("Abandoned Carts popup: WhatsApp", () => {
  test("O-E1 a logged-in cart with a number has a wa.me link that opens in a new tab safely", async ({ page, context }) => {
    await openPopup(page, context);
    const link = waLink(cartBox(page, "k1"));
    await expect(link).toBeVisible();
    expect(await link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    await expect(link).toHaveAttribute("target", "_blank");
    const rel = await link.getAttribute("rel");
    expect(rel).toMatch(/noopener/);
    expect(rel).toMatch(/noreferrer/);
  });

  test("O-E2 the message names the first item, '+1', the value and the customer; it has no link and no secrets", async ({ page, context }) => {
    await openPopup(page, context);
    const text = await textOf(waLink(cartBox(page, "k1")));
    expect(text).toContain("Asha Verma जी");
    expect(text).toContain(BLANKET);
    expect(text).toMatch(/\+1/);
    expect(text).toContain("₹3,130");
    expect(text).toContain("Mittal Collections");
    expect(text).not.toMatch(/https?:|\/cart|mittalcollections\.com|buyer@example|9876543210|password|otp|token/i);
    expect(text).not.toMatch(/discount|offer|free|coupon|छूट|ऑफर/i);
  });

  test("O-E3 a guest cart has a disabled WhatsApp button, not a link", async ({ page, context }) => {
    await openPopup(page, context);
    await expect(waOff(cartBox(page, "k2"))).toBeDisabled();
    await expect(waLink(cartBox(page, "k2"))).toHaveCount(0);
  });

  test("O-E4 a logged-in customer with no usable mobile has a disabled button", async ({ page, context }) => {
    await openPopup(page, context);
    await expect(waOff(cartBox(page, "k3"))).toBeDisabled();
    await expect(waLink(cartBox(page, "k3"))).toHaveCount(0);
  });

  test("O-E5 a customer who turned reminders off has a disabled button", async ({ page, context }) => {
    await openPopup(page, context);
    await expect(waOff(cartBox(page, "k4"))).toBeDisabled();
    await expect(waLink(cartBox(page, "k4"))).toHaveCount(0);
  });

  test("O-E6 a cart whose reminder email went out keeps its link and still shows the Reminder sent badge", async ({ page, context }) => {
    await openPopup(page, context);
    const box = cartBox(page, "k5");
    await expect(box.getByText("Reminder sent")).toBeVisible();
    await expect(waLink(box)).toBeVisible();
    expect(await textOf(waLink(box))).toMatch(/Hello|Hi|Dear/);
  });

  test("O-E7 Sort by and Remove still work with the new control in place", async ({ page, context }) => {
    const seen = await openPopup(page, context);
    const order = () => page.getByTestId("abandoned-cart").evaluateAll((els) => els.map((el) => el.getAttribute("data-cart-id")));
    expect(await order()).toEqual(["k1", "k2", "k3", "k4", "k5"]);
    await page.getByTestId("abandoned-carts-modal").getByLabel("Sort by").selectOption({ label: "Oldest first" });
    expect(await order()).toEqual(["k5", "k4", "k3", "k2", "k1"]);

    await page.once("dialog", (d) => d.accept());
    await cartBox(page, "k3").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByTestId("abandoned-cart")).toHaveCount(4);
    expect(seen.writes).toEqual(["DELETE /api/admin/abandoned-carts/k3"]);
  });

  test("O-E8 restricted staff with the Reports permission see no WhatsApp control, even if the answer had a number", async ({ page, context }) => {
    await openPopup(page, context, STAFF);
    await expect(page.getByRole("link", { name: /whatsapp/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /whatsapp/i })).toHaveCount(0);
  });

  test("O-E9 the popup never contacts WhatsApp itself and makes no write request of its own", async ({ page, context }) => {
    const seen = await openPopup(page, context);
    await expect(waLink(cartBox(page, "k1"))).toBeVisible();
    expect(seen.outside).toHaveLength(0);
    expect(seen.writes).toEqual([]);
  });
});

const rowOf = (page, name) => page.getByRole("row").filter({ hasText: name });
const namesShown = async (page) => {
  const all = ["Asha Verma", "Bela Shah", "Chitra Rao", "Dev Google", "Esha Cancelled", "Farah OptOut"];
  const shown = [];
  for (const n of all) if ((await rowOf(page, n).count()) > 0) shown.push(n);
  return shown;
};

const openCustomers = async (page, context, user = FULL_ADMIN) => {
  const seen = await login(page, context, user);
  await page.goto("/admin/customers");
  await expect(page.getByRole("heading", { name: "Manage Customers" })).toBeVisible();
  await expect(rowOf(page, "Asha Verma")).toBeVisible();
  return seen;
};

test.describe("Customers page: filters and WhatsApp", () => {
  test("O-E10 the page has a 'No purchase yet' and a 'Valid mobile' filter", async ({ page, context }) => {
    await openCustomers(page, context);
    await expect(page.getByLabel("No purchase yet")).toBeVisible();
    await expect(page.getByLabel("Valid mobile")).toBeVisible();
    expect(await namesShown(page)).toHaveLength(6);
  });

  test("O-E11 'No purchase yet' hides customers who bought; one with only a cancelled order stays", async ({ page, context }) => {
    await openCustomers(page, context);
    await page.getByLabel("No purchase yet").check();
    expect(await namesShown(page)).toEqual(["Asha Verma", "Chitra Rao", "Dev Google", "Esha Cancelled", "Farah OptOut"]);
  });

  test("O-E12 'Valid mobile' keeps only customers with a usable mobile", async ({ page, context }) => {
    await openCustomers(page, context);
    await page.getByLabel("Valid mobile").check();
    expect(await namesShown(page)).toEqual(["Asha Verma", "Bela Shah", "Esha Cancelled", "Farah OptOut"]);
  });

  test("O-E13 both filters together are an AND, and unticking brings everyone back", async ({ page, context }) => {
    await openCustomers(page, context);
    await page.getByLabel("No purchase yet").check();
    await page.getByLabel("Valid mobile").check();
    expect(await namesShown(page)).toEqual(["Asha Verma", "Esha Cancelled", "Farah OptOut"]);
    await page.getByLabel("No purchase yet").uncheck();
    await page.getByLabel("Valid mobile").uncheck();
    expect(await namesShown(page)).toHaveLength(6);
  });

  test("O-E14 a WhatsApp link only for customers with a number, reminders on and no purchase yet", async ({ page, context }) => {
    await openCustomers(page, context);
    for (const name of ["Asha Verma", "Esha Cancelled"]) {
      await expect(waLink(rowOf(page, name)), name).toBeVisible();
      expect(await waLink(rowOf(page, name)).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);
      // opens in a new tab, and the new tab gets neither the opener nor the referrer
      await expect(waLink(rowOf(page, name)), name).toHaveAttribute("target", "_blank");
      const rel = await waLink(rowOf(page, name)).getAttribute("rel");
      expect(rel, name).toMatch(/noopener/);
      expect(rel, name).toMatch(/noreferrer/);
    }
    for (const name of ["Bela Shah", "Chitra Rao", "Dev Google", "Farah OptOut"]) {
      await expect(waOff(rowOf(page, name)), name).toBeDisabled();
      await expect(waLink(rowOf(page, name)), name).toHaveCount(0);
    }
  });

  test("O-E15 the message is in the customer's language, neutral about orders, and has no link or secrets", async ({ page, context }) => {
    await openCustomers(page, context);
    const en = await textOf(waLink(rowOf(page, "Asha Verma")));
    const hi = await textOf(waLink(rowOf(page, "Esha Cancelled")));
    expect(en).toMatch(/Hello Asha Verma|Hi Asha Verma|Dear Asha Verma/);
    expect(hi).toContain("Esha Cancelled जी");
    for (const full of [en, hi]) {
      expect(full).toContain("Mittal Collections");
      // (the customer's own name, "Esha Cancelled", is not part of the wording)
      const text = full.replace("Esha Cancelled", "").replace("Asha Verma", "");
      expect(text).not.toMatch(/https?:|mittalcollections\.com|cancel|रद्द|refund|रिफंड|payment|पेमेंट|password|otp|token|@|\b\d{4,}\b/i);
    }
  });

  test("O-E16 'Had a cancelled order' shows only for the customer who has one", async ({ page, context }) => {
    await openCustomers(page, context);
    await expect(rowOf(page, "Esha Cancelled").getByText("Had a cancelled order")).toBeVisible();
    await expect(page.getByText("Had a cancelled order")).toHaveCount(1);
  });

  test("O-E17 searching works for a customer with no mobile (a Google sign-up) and does not break the page", async ({ page, context }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(`${e.message} @ ${(e.stack || "").split("\n").slice(1, 3).join(" | ")}`));
    await openCustomers(page, context);
    await page.getByPlaceholder(/search by name, email or mobile/i).fill("dev");
    await expect(rowOf(page, "Dev Google")).toBeVisible();
    expect(await namesShown(page)).toEqual(["Dev Google"]);
    await page.getByPlaceholder(/search by name, email or mobile/i).fill("98765000");
    await expect(rowOf(page, "Bela Shah")).toBeVisible();
    // (the storefront's wishlist loader chokes on this file's generic mock
    // answer for /api/wishlist; that has nothing to do with this page)
    expect(errors.filter((message) => !message.includes("WishlistContext"))).toEqual([]);
  });

  test("O-E18 the existing columns, Block / Delete and the order count are unchanged", async ({ page, context }) => {
    await openCustomers(page, context);
    await expect(page.getByRole("columnheader", { name: "Orders" })).toBeVisible();
    await expect(rowOf(page, "Bela Shah").getByRole("button", { name: "Block" })).toBeVisible();
    await expect(rowOf(page, "Bela Shah").getByRole("button", { name: "Delete" })).toBeVisible();
    await expect(rowOf(page, "Bela Shah")).toContainText("₹2400");
  });

  test("O-E19 restricted staff see no WhatsApp control and no 'Valid mobile' filter", async ({ page, context }) => {
    await openCustomers(page, context, STAFF);
    await expect(page.getByRole("link", { name: /whatsapp/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /whatsapp/i })).toHaveCount(0);
    await expect(page.getByLabel("Valid mobile")).toHaveCount(0);
  });

  test("O-E20 the page never contacts WhatsApp itself and makes no write request", async ({ page, context }) => {
    const seen = await openCustomers(page, context);
    await page.getByLabel("No purchase yet").check();
    await expect(waLink(rowOf(page, "Asha Verma"))).toBeVisible();
    expect(seen.outside).toHaveLength(0);
    expect(seen.writes).toEqual([]);
  });
});

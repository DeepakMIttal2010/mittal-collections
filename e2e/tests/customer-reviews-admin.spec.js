import { test, expect } from "@playwright/test";

// Customer Reviews: admin page and its bell alert. The API is fully mocked in the
// browser and every unmocked write is aborted, so nothing reaches a server.

const DEV_PORTS = new Set(["5173", "5174", "5175"]);
const ID = "665f0000000000000000c001";
const OWNER = { _id: "admin-1", name: "E2E Owner", email: "e2e-owner@example.invalid", role: "admin", adminRole: null };
const REVIEW = {
  _id: ID, reviewNo: "CR-ABCD2345", type: "service", topics: ["delivery"], rating: 1, title: "", status: "pending",
  content: "Late delivery. <b>Call</b> 9822222222", name: "Asha Verma", productText: "", publishConsent: true,
  wantsReply: true, createdAt: "2026-12-30T06:00:00.000Z",
};

async function setup(page, { user = OWNER, review = {} } = {}) {
  const state = {
    puts: [],
    bell: { customer: 1, messages: 1 },
    review: {
      ...REVIEW, mobile: "9822222222", email: "", orderNumber: "", consentAt: REVIEW.createdAt, detailsConsentAt: REVIEW.createdAt, detailsConsentVersion: "2027-01-v1", removalRequestedAt: null, publicText: null, publicTitle: null,
      history: [{ action: "submitted", from: null, to: "pending", byName: "customer", at: REVIEW.createdAt }], ...review,
    },
  };
  await page.addInitScript((u) => {
    for (const [t, k] of [["adminToken", "adminUser"], ["token", "user"]]) {
      localStorage.setItem(t, "e2e-fake-token");
      localStorage.setItem(k, JSON.stringify(u));
    }
  }, user);
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!url.pathname.startsWith("/api/") || DEV_PORTS.has(url.port)) return route.continue();
    const at = url.pathname.replace("/api/customer-reviews", "");
    if (req.method() === "PUT" && url.pathname.startsWith("/api/customer-reviews/")) {
      const body = req.postDataJSON();
      state.puts.push([at, body]);
      if (at.endsWith("/seen") || at === "/mark-all-read") state.bell.customer = 0;
      else if (body.reasonCode === "customer_request") state.review.removalRequestedAt = `${body.requestedOn}T00:00:00+05:30`;
      if (at.endsWith("/status")) {
        state.review.history.push({ action: "status", from: state.review.status, to: body.status, reasonCode: body.reasonCode, reason: body.reason, byName: "E2E Owner", at: REVIEW.createdAt });
        state.review.status = body.status;
      } else if (at.endsWith("/redact")) state.review.publicText = "Late delivery. Call •••";
      return route.fulfill({ json: { success: true } });
    }
    if (req.method() === "PUT" && url.pathname === "/api/admin/notifications/mark-all-read") {
      state.puts.push(["all", null]);
      state.bell.messages = 0;
      return route.fulfill({ json: { success: true } });
    }
    if (req.method() !== "GET") return route.abort();
    if (url.pathname === "/api/admin/notifications") {
      const { customer, messages } = state.bell;
      const notifications = [
        ...(customer ? [{ id: ID, type: "customer-review", title: "New customer review · 1★", subtitle: "Service · Wants a reply", createdAt: REVIEW.createdAt, link: "/admin/customer-reviews" }] : []),
        ...(messages ? [{ id: "m1", type: "message", title: "New message from Ravi", subtitle: "Hi", createdAt: REVIEW.createdAt, link: "/admin/messages" }] : []),
      ];
      return route.fulfill({ json: { success: true, notifications, totalUnread: customer + messages, unseenCustomerReviewsCount: customer } });
    }
    if (url.pathname === "/api/customer-reviews/admin") {
      const { mobile: _m, history: _h, ...row } = state.review;
      return route.fulfill({ json: { success: true, reviews: [row], total: 1, page: 1, pages: 1, submissionsOpen: false } });
    }
    if (at === `/admin/${ID}`) {
      const nextStatuses = state.review.removalRequestedAt ? [] : state.review.status === "pending" ? ["approved", "rejected", "deleted"] : ["pending"];
      return route.fulfill({ json: { success: true, review: state.review, nextStatuses } });
    }
    return route.fulfill({ json: { success: false } });
  });
  return state;
}

const noOverflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("lists without contact details, says the feature is off, and shows text safely", async ({ page }) => {
  await setup(page);
  await page.goto("/admin/customer-reviews");
  await expect(page.getByRole("heading", { name: "Customer Reviews" })).toBeVisible();
  await expect(page.getByText(/feature is switched off/)).toBeVisible();
  await expect(page.getByText("Mobile (private)")).toHaveCount(0);
  await page.getByRole("button", { name: /Asha Verma/ }).click();
  await expect(page.getByText("Mobile (private)")).toBeVisible();
  await expect(page.getByText("The customer has asked for a reply.")).toBeVisible();
  // Typed HTML is shown as text, not run as HTML.
  await expect(page.getByText("<b>Call</b>").first()).toBeVisible();
  expect(await noOverflow(page)).toBeLessThanOrEqual(0);
});

test("rejecting asks for a reason first, then shows it in the history", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/admin/customer-reviews");
  await page.getByRole("button", { name: /Asha Verma/ }).click();
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  expect(state.puts).toHaveLength(0);
  await page.getByRole("button", { name: "Confirm reject" }).click();
  expect(state.puts).toHaveLength(0); // no reason chosen yet
  await page.getByLabel("Reason").selectOption("spam");
  await page.getByRole("button", { name: "Confirm reject" }).click();
  await expect(page.getByText("Pending → Rejected")).toBeVisible();
  expect(state.puts).toEqual([[`/${ID}/status`, { status: "rejected", expectedStatus: "pending", reasonCode: "spam", reason: "" }]]);
  await expect(page.getByRole("button", { name: "Move back to pending" })).toBeVisible();
});

test("hides exact words and shows the public version beside the original", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/admin/customer-reviews");
  await page.getByRole("button", { name: /Asha Verma/ }).click();
  await page.getByText("Hide personal details").click();
  await page.getByLabel("Words to hide, one per line").fill("9822222222\n");
  await page.getByRole("button", { name: "Hide these words" }).click();
  await expect(page.getByText("Late delivery. Call •••")).toBeVisible();
  expect(state.puts).toEqual([[`/${ID}/redact`, { hide: ["9822222222"] }]]);
});

test("a removal the customer asked for needs its date and is final", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/admin/customer-reviews");
  await page.getByRole("button", { name: /Asha Verma/ }).click();
  // Not offered among the ordinary delete reasons.
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByLabel("Reason").locator("option", { hasText: "Customer asked" })).toHaveCount(0);

  await page.getByRole("button", { name: "Remove at customer's request" }).click();
  await expect(page.getByText(/This cannot be undone/)).toBeVisible();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  expect(state.puts).toHaveLength(0); // no date yet
  await page.getByLabel("Day the customer asked").fill("2026-12-30");
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(page.getByText(/asked for removal on 30\/12\/2026/)).toBeVisible();
  expect(state.puts).toEqual([[`/${ID}/status`, { status: "deleted", expectedStatus: "pending", reasonCode: "customer_request", reason: "", requestedOn: "2026-12-30" }]]);
  for (const name of ["Move back to pending", "Remove at customer's request", "Delete"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  expect(await noOverflow(page)).toBeLessThanOrEqual(0);
});

test("the bell clears customer reviews and other alerts separately", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/admin/customer-reviews");
  await page.locator(".notification-btn").click();
  await expect(page.locator(".notification-badge")).toHaveText("2");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.locator(".notification-badge")).toHaveText("1");
  await expect(page.getByText("Service · Wants a reply")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mark customer reviews as read (1)" }).click();
  await expect(page.locator(".notification-badge")).toHaveCount(0);
  await expect(page.getByText("No new notifications")).toBeVisible();
  expect(state.puts.map(([at]) => at)).toEqual(["all", "/mark-all-read"]);
});

test("clicking the alert marks only that review as seen and opens the page", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/admin");
  await page.locator(".notification-btn").click();
  await page.getByRole("button", { name: /New customer review/ }).click();
  await expect(page).toHaveURL(/\/admin\/customer-reviews/);
  await expect(page.locator(".notification-badge")).toHaveText("1");
  expect(state.puts.map(([at]) => at)).toEqual([`/${ID}/seen`]);
});

test("private feedback cannot be approved", async ({ page }) => {
  await setup(page, { review: { publishConsent: false } });
  await page.goto("/admin/customer-reviews");
  await page.getByRole("button", { name: /Asha Verma/ }).click();
  await expect(page.getByText(/^Private feedback:/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toBeDisabled();
});

test("staff with only the product-review permission cannot open the page", async ({ page }) => {
  await setup(page, { user: { ...OWNER, adminRole: { name: "Reviews staff", permissions: ["reviews"], writeAccess: [] } } });
  await page.goto("/admin/customer-reviews");
  await expect(page.getByText("Asha Verma")).toHaveCount(0);
  await expect(page.locator('a[href="/admin/customer-reviews"]')).toHaveCount(0);
});

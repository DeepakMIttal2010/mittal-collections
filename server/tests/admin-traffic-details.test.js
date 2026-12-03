import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// SC-3b: the Reports page's traffic sections open detail lists.
//   GET /api/admin/reports/traffic-details?metric=visits  with ONE of
//     path=...                      Most Visited Pages row
//     device=...                    Visits by Device row
//     country=&region=&city=        Visitor Locations row (raw keys from the
//                                   report's row.key; "(none)" = not recorded)
//     step=visitors|product|cart|checkout   Conversion Funnel step
//   GET ...?metric=searches&query=... [&zero=1]   Top / Zero-Result Searches row
// Each list's totals equal the number on its row (one shared definition --
// e.g. the funnel's step paths live in one place). FN-01 (D7): the
// "Viewed a Product" step also counts Hindi /hi/product/ pages.
// D5/D6 + owner condition 2: visit rows carry only time, page, device and
// location -- no visitor ID, user, name, email or phone, on screen or in
// export; search rows only query, time and result count.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import Role from "../models/Role.js";
import { createUser, signToken } from "./helpers.js";

const RANGE = { startDate: "2026-11-01", endDate: "2026-11-30" };
const ist = (day, time = "12:00:00") => new Date(`${day}T${time}+05:30`);
const VISITS = () => mongoose.connection.collection("pagevisits");
const SEARCHES = () => mongoose.connection.collection("searchlogs");

const ownerToken = async () => signToken(await createUser({ role: "admin" }));
const details = (token, query) =>
  request(app).get("/api/admin/reports/traffic-details").query({ ...RANGE, ...query }).set("Authorization", `Bearer ${token}`);
const report = async (token) => {
  const res = await request(app).get("/api/admin/reports").query(RANGE).set("Authorization", `Bearer ${token}`);
  expect(res.status).toBe(200);
  return res.body;
};

const visit = (visitorId, path, overrides = {}) => ({
  visitorId,
  path,
  device: "mobile",
  country: "IN",
  region: "UP",
  city: "Ghaziabad",
  createdAt: ist("2026-11-10"),
  ...overrides,
});

const seedVisits = (userId) =>
  VISITS().insertMany([
    visit("v1", "/", { device: "desktop" }),
    visit("v1", "/product/aaa/tulip", { device: "desktop" }),
    visit("v1", "/cart", { device: "desktop" }),
    visit("v2", "/product/aaa/tulip", { user: userId }),
    visit("v2", "/checkout", { user: userId }),
    visit("v2", "/cart"),
    visit("v3", "/hi/product/bbb/lily"), // Hindi product page (FN-01)
    visit("v4", "/category/bedsheets", { country: "IN", region: "DL", city: "New Delhi" }),
    visit("v5", "/", { device: null, country: null, region: null, city: null }),
    visit("v6", "/product/aaa/tulip", { createdAt: ist("2026-10-31", "23:59:00") }), // before range
    visit("v7", "/product/aaa/tulip", { createdAt: ist("2026-12-01", "00:01:00") }), // after range
  ]);

describe("SC-3b: access and validation", () => {
  it("1. 401 without a token, 403 without the Reports permission, 400 for an unknown metric or step", async () => {
    expect((await request(app).get("/api/admin/reports/traffic-details").query({ ...RANGE, metric: "visits", step: "visitors" })).status).toBe(401);
    const role = await Role.create({ name: "Orders only", permissions: ["orders"], writeAccess: [] });
    const staff = signToken(await createUser({ role: "admin", adminRole: role._id }));
    expect((await details(staff, { metric: "visits", step: "visitors" })).status).toBe(403);
    const token = await ownerToken();
    expect((await details(token, { metric: "clicks" })).status).toBe(400);
    expect((await details(token, { metric: "visits", step: "wishlist" })).status).toBe(400);
  });
});

describe("SC-3b: visits drill-downs reconcile with their rows", () => {
  it("2. a Most Visited Pages row: its visits in range only, total == the row", async () => {
    const token = await ownerToken();
    await seedVisits();
    const res = await details(token, { metric: "visits", path: "/product/aaa/tulip", export: 1 });
    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(2);
    const row = (await report(token)).topPages.find((p) => p._id === "/product/aaa/tulip");
    expect(res.body.totals.visits).toBe(row.visits);
  });

  it("3. a Visits by Device row, including the 'not recorded' device", async () => {
    const token = await ownerToken();
    await seedVisits();
    const { deviceBreakdown } = await report(token);
    for (const d of deviceBreakdown) {
      const res = await details(token, { metric: "visits", device: d._id ?? "(none)" });
      expect(res.body.totals.visits, String(d._id)).toBe(d.count);
    }
  });

  it("4. a Visitor Locations row: raw keys on the row, visits and unique visitors both match", async () => {
    const token = await ownerToken();
    await seedVisits();
    const { locationBreakdown } = await report(token);
    expect(locationBreakdown.length).toBeGreaterThan(1);
    for (const loc of locationBreakdown) {
      expect(loc).toHaveProperty("key");
      const k = loc.key;
      const res = await details(token, {
        metric: "visits",
        country: k.country ?? "(none)",
        region: k.region ?? "(none)",
        city: k.city ?? "(none)",
      });
      expect(res.body.totals.visits, loc.city).toBe(loc.visits);
      expect(res.body.totals.visitors, loc.city).toBe(loc.uniqueVisitors);
    }
  });

  it("5. funnel steps: each step's visitors == the funnel number (visitors, product, cart, checkout)", async () => {
    const token = await ownerToken();
    await seedVisits();
    const { funnel } = await report(token);
    const expected = { visitors: funnel.visitors, product: funnel.productViewers, cart: funnel.cartViewers, checkout: funnel.checkoutViewers };
    for (const [step, value] of Object.entries(expected)) {
      const res = await details(token, { metric: "visits", step });
      expect(res.status, step).toBe(200);
      expect(res.body.totals.visitors, step).toBe(value);
    }
  });

  it("6. FN-01: 'Viewed a Product' counts Hindi product pages too (v1, v2 English + v3 Hindi = 3)", async () => {
    const token = await ownerToken();
    await seedVisits();
    expect((await report(token)).funnel.productViewers).toBe(3);
    const res = await details(token, { metric: "visits", step: "product", export: 1 });
    expect(res.body.totals.visitors).toBe(3);
    expect(res.body.rows.some((r) => r.path.startsWith("/hi/product/"))).toBe(true);
  });

  it("7. IST day boundaries: 23:59 IST before the start and 00:01 IST after the end are excluded", async () => {
    const token = await ownerToken();
    await seedVisits();
    const res = await details(token, { metric: "visits", path: "/product/aaa/tulip", export: 1 });
    const times = res.body.rows.map((r) => new Date(r.date).toISOString());
    expect(times).not.toContain(ist("2026-10-31", "23:59:00").toISOString());
    expect(times).not.toContain(ist("2026-12-01", "00:01:00").toISOString());
  });

  it("8. visit rows carry only time, page, device and location -- never visitor ID, user or contact details", async () => {
    const token = await ownerToken();
    const shopper = await createUser({ name: "Asha Verma", email: "sc3b-shopper@example.com", mobile: "9811100099" });
    await seedVisits(shopper._id);
    // Both the on-screen page and the export (the CSV is built from it) --
    // the privacy rule covers both (Step 3 gap M12b).
    for (const query of [{}, { export: 1 }]) {
      const res = await details(token, { metric: "visits", step: "checkout", ...query });
      expect(res.body.rows.length, JSON.stringify(query)).toBeGreaterThan(0);
      for (const row of res.body.rows) {
        expect(Object.keys(row).sort(), JSON.stringify(query)).toEqual(["city", "country", "date", "device", "id", "path", "region"]);
      }
      const body = JSON.stringify(res.body);
      for (const leak of ["v2", "Asha", "sc3b-shopper", "9811100099", String(shopper._id)]) expect(body, JSON.stringify(query)).not.toContain(leak);
    }
  });

  it("9. pagination (25/page) and export (all filtered rows)", async () => {
    const token = await ownerToken();
    await VISITS().insertMany(Array.from({ length: 27 }, (_, i) => visit(`p${i}`, "/cart", { createdAt: ist(`2026-11-${String(i + 1).padStart(2, "0")}`) })));
    const second = await details(token, { metric: "visits", path: "/cart", limit: 25, page: 2 });
    expect(second.body.total).toBe(27);
    expect(second.body.rows).toHaveLength(2);
    expect((await details(token, { metric: "visits", path: "/cart", export: 1 })).body.rows).toHaveLength(27);
  });

  it("11. export stops at 5,000 rows and says so (truncated), with the full total", async () => {
    const token = await ownerToken();
    // 5,001 visits to one page, one per minute from 1 Nov 00:00 IST -- all in range.
    const start = ist("2026-11-01", "00:00:00").getTime();
    await VISITS().insertMany(Array.from({ length: 5001 }, (_, i) => visit(`b${i}`, "/bulk", { createdAt: new Date(start + i * 60000) })));
    const full = await details(token, { metric: "visits", path: "/bulk", export: 1 });
    expect(full.status).toBe(200);
    expect(full.body.rows).toHaveLength(5000);
    expect(full.body.total).toBe(5001);
    expect(full.body.truncated).toBe(true);
    // One row fewer -> not truncated.
    await VISITS().deleteOne({ visitorId: "b0" });
    const exact = await details(token, { metric: "visits", path: "/bulk", export: 1 });
    expect(exact.body.rows).toHaveLength(5000);
    expect(exact.body.truncated).toBe(false);
  });

  it("12. rows per page must be 25, 50 or 100", async () => {
    const token = await ownerToken();
    expect((await details(token, { metric: "visits", path: "/cart", limit: 50 })).status).toBe(200);
    expect((await details(token, { metric: "visits", path: "/cart", limit: 7 })).status).toBe(400);
    expect((await details(token, { metric: "visits", path: "/cart", limit: 100000 })).status).toBe(400);
  });
});

describe("SC-3b: unknown metric", () => {
  it("13. an unknown metric is refused even when a search query is given", async () => {
    const token = await ownerToken();
    expect((await details(token, { metric: "clicks", query: "x" })).status).toBe(400);
  });
});

describe("SC-3b: searches", () => {
  it("10. a Top Search row lists that query's searches (time + result count only) and totals the row; zero=1 matches Zero-Result", async () => {
    const token = await ownerToken();
    await SEARCHES().insertMany([
      { query: "flannel", resultCount: 8, createdAt: ist("2026-11-05") },
      { query: "flannel", resultCount: 0, createdAt: ist("2026-11-06") },
      { query: "flannel", resultCount: 8, createdAt: ist("2026-11-07") },
      { query: "velvet", resultCount: 0, createdAt: ist("2026-11-08") },
      { query: "flannel", resultCount: 8, createdAt: ist("2026-10-20") }, // before range
    ]);
    const { search } = await report(token);
    const top = search.topSearches.find((s) => s.query === "flannel");
    const res = await details(token, { metric: "searches", query: "flannel", export: 1 });
    expect(res.status).toBe(200);
    expect(res.body.totals.searches).toBe(top.count);
    for (const row of res.body.rows) expect(Object.keys(row).sort()).toEqual(["date", "id", "query", "resultCount"]);

    const zeroRow = search.zeroResultSearches.find((s) => s.query === "flannel");
    const zero = await details(token, { metric: "searches", query: "flannel", zero: 1 });
    expect(zero.body.totals.searches).toBe(zeroRow.count);
    expect(zero.body.rows.every((r) => r.resultCount === 0)).toBe(true);
  });
});

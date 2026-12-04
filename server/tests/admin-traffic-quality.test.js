import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// Traffic quality ("Likely automated", owner decision 2026-12-03).
// Rule, per visit, no single-page condition:
//   country recorded AND country != "IN" AND device == "Desktop" AND city empty
// Nothing is deleted or marked in the database -- visits are classified when
// a report is built. Reports default to all traffic ("traffic" omitted or
// =all) and also always report how many visits/visitors match the rule and
// how many do not, plus the all-traffic totals, so the original and
// adjusted numbers are both visible in either mode.
// traffic=human leaves the matching visits out of every visit-based number
// (tiles, funnel, devices, pages, locations, visits over time) and out of
// the drill-downs behind them, so lists still total their numbers.
// India Desktop visits without a city are NOT matched (owner decision).
// No visitor ID is ever returned by the new fields.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import { createUser, signToken } from "./helpers.js";
// Loaded inside the tests so the report tests still run (and fail on their
// own assertions) before the rule module exists.
const rule = () => import("../utils/trafficQuality.js");

const RANGE = { startDate: "2026-11-01", endDate: "2026-11-30" };
const ist = (day, time = "12:00:00") => new Date(`${day}T${time}+05:30`);
const VISITS = () => mongoose.connection.collection("pagevisits");

const ownerToken = async () => signToken(await createUser({ role: "admin" }));
const get = (token, path, query = {}) => request(app).get(path).query({ ...RANGE, ...query }).set("Authorization", `Bearer ${token}`);
const report = async (token, query = {}) => {
  const res = await get(token, "/api/admin/reports", query);
  expect(res.status).toBe(200);
  return res.body;
};

const visit = (visitorId, path, fields, createdAt = ist("2026-11-10")) => ({ visitorId, path, region: "", ...fields, createdAt });

// 11 visits by 9 visitors; 4 visits (by 4 visitors) match the rule.
//   human visits 7, human visitors 6 (tqM1 has one visit of each kind)
const seed = () =>
  VISITS().insertMany([
    visit("tqH1", "/", { country: "IN", region: "UP", city: "Ghaziabad", device: "Mobile" }),
    visit("tqH1", "/product/aaa/one", { country: "IN", region: "UP", city: "Ghaziabad", device: "Mobile" }),
    visit("tqH2", "/product/bbb/two", { country: "IN", city: "", device: "Desktop" }), // India desktop, no city: human
    visit("tqH3", "/cart", { country: "US", city: "", device: "Mobile" }), // foreign mobile: human
    visit("tqH4", "/checkout", { country: "GB", region: "ENG", city: "London", device: "Desktop" }), // has a city: human
    visit("tqH5", "/", { country: "", city: "", device: "Desktop" }), // no country: human
    visit("tqA1", "/product/ccc/three", { country: "JP", city: "", device: "Desktop" }),
    visit("tqA2", "/product/ddd/four", { country: "JP", city: null, device: "Desktop" }), // null city counts as empty
    visit("tqA3", "/cart", { country: "SG", city: "", device: "Desktop" }),
    visit("tqM1", "/", { country: "JP", city: "", device: "Desktop" }),
    visit("tqM1", "/product/eee/five", { country: "IN", region: "DL", city: "New Delhi", device: "Mobile" }),
  ]);

describe("Traffic quality rule", () => {
  it("1. matches only foreign Desktop visits with no city", async () => {
    const { isLikelyAutomated } = await rule();
    const cases = [
      [{ country: "JP", device: "Desktop", city: "" }, true],
      [{ country: "SG", device: "Desktop", city: null }, true],
      [{ country: "US", device: "Desktop" }, true], // city missing
      [{ country: "IN", device: "Desktop", city: "" }, false], // India, owner decision
      [{ country: "US", device: "Mobile", city: "" }, false],
      [{ country: "JP", device: "Tablet", city: "" }, false],
      [{ country: "GB", device: "Desktop", city: "London" }, false],
      [{ country: "", device: "Desktop", city: "" }, false],
      [{ country: null, device: "Desktop", city: "" }, false],
    ];
    for (const [v, expected] of cases) expect(isLikelyAutomated(v), JSON.stringify(v)).toBe(expected);
  });

  it("2. the database match and the function agree on every stored visit", async () => {
    const { isLikelyAutomated, LIKELY_AUTOMATED_MATCH } = await rule();
    await seed();
    const all = await VISITS().find({}).toArray();
    const byFunction = all.filter(isLikelyAutomated).map((v) => String(v._id)).sort();
    const byQuery = (await VISITS().find(LIKELY_AUTOMATED_MATCH).toArray()).map((v) => String(v._id)).sort();
    expect(byQuery).toEqual(byFunction);
    expect(byQuery).toHaveLength(4);
  });
});

describe("Reports: all traffic (default) shows both numbers", () => {
  it("3. default report is unchanged and adds the likely-automated counts", async () => {
    const token = await ownerToken();
    await seed();
    const body = await report(token);
    expect(body.summary.totalVisits).toBe(11);
    expect(body.summary.uniqueVisitors).toBe(9);
    expect(body.funnel.productViewers).toBe(5);
    expect(body.trafficQuality).toEqual({ mode: "all", allVisits: 11, allVisitors: 9, likelyAutomatedVisits: 4, likelyAutomatedVisitors: 4, humanVisits: 7, humanVisitors: 6 });
    expect((await report(token, { traffic: "all" })).trafficQuality.mode).toBe("all");
  });

  it("4. each location row says how many of its visits are likely automated", async () => {
    const token = await ownerToken();
    await seed();
    const { locationBreakdown } = await report(token);
    for (const row of locationBreakdown) {
      const expected = row.key.country === "JP" || row.key.country === "SG" ? row.visits : 0;
      expect(row.likelyAutomatedVisits, JSON.stringify(row.key)).toBe(expected);
    }
    expect(locationBreakdown.reduce((sum, row) => sum + row.likelyAutomatedVisits, 0)).toBe(4);
  });
});

describe("Reports: traffic=human leaves likely-automated visits out", () => {
  it("5. tiles, funnel, devices, pages, locations and visits over time all exclude them", async () => {
    const token = await ownerToken();
    await seed();
    const body = await report(token, { traffic: "human" });
    expect(body.trafficQuality).toEqual({ mode: "human", allVisits: 11, allVisitors: 9, likelyAutomatedVisits: 4, likelyAutomatedVisitors: 4, humanVisits: 7, humanVisitors: 6 });
    expect(body.summary.totalVisits).toBe(7);
    expect(body.summary.uniqueVisitors).toBe(6);
    expect(body.summary.newVisitors + body.summary.returningVisitors).toBe(6);
    expect(body.funnel).toMatchObject({ visitors: 6, productViewers: 3, cartViewers: 1, checkoutViewers: 1 });
    const devices = Object.fromEntries(body.deviceBreakdown.map((d) => [d._id, d.count]));
    expect(devices).toEqual({ Mobile: 4, Desktop: 3 });
    expect(body.topPages.map((p) => p._id)).not.toContain("/product/ccc/three");
    expect(body.locationBreakdown.some((l) => ["JP", "SG"].includes(l.key.country))).toBe(false);
    expect(body.locationBreakdown.reduce((sum, l) => sum + l.visits, 0)).toBe(7);
    expect(body.visitsOverTime.reduce((sum, d) => sum + d.visits, 0)).toBe(7);
  });

  it("6. orders and revenue do not change with the traffic switch", async () => {
    const token = await ownerToken();
    await seed();
    const all = await report(token);
    const human = await report(token, { traffic: "human" });
    expect(human.funnel.ordersPlaced).toBe(all.funnel.ordersPlaced);
    expect(human.summary.totalOrders).toBe(all.summary.totalOrders);
    expect(human.summary.totalRevenue).toBe(all.summary.totalRevenue);
  });

  it("7. a visitor seen before the range only as likely automated is new, not returning, in human mode", async () => {
    const token = await ownerToken();
    await VISITS().insertMany([
      visit("tqR1", "/", { country: "JP", city: "", device: "Desktop" }, ist("2026-10-20")),
      visit("tqR1", "/", { country: "IN", region: "UP", city: "Noida", device: "Mobile" }),
    ]);
    expect((await report(token)).summary.returningVisitors).toBe(1);
    const human = await report(token, { traffic: "human" });
    expect(human.summary).toMatchObject({ uniqueVisitors: 1, newVisitors: 1, returningVisitors: 0 });
  });

  it("8. an unknown traffic value is refused", async () => {
    const token = await ownerToken();
    expect((await get(token, "/api/admin/reports", { traffic: "bots" })).status).toBe(400);
  });
});

describe("Drill-downs follow the switch and still total their numbers", () => {
  it("9. traffic-details with traffic=human matches the human report (funnel, device, location)", async () => {
    const token = await ownerToken();
    await seed();
    const human = await report(token, { traffic: "human" });
    const details = (q) => get(token, "/api/admin/reports/traffic-details", { metric: "visits", traffic: "human", ...q });
    expect((await details({ step: "product" })).body.totals.visitors).toBe(human.funnel.productViewers);
    expect((await details({ step: "visitors" })).body.totals.visitors).toBe(human.funnel.visitors);
    expect((await details({ device: "Desktop" })).body.totals.visits).toBe(3);
    const loc = human.locationBreakdown[0];
    const res = await details({ country: loc.key.country ?? "(none)", region: loc.key.region ?? "(none)", city: loc.key.city ?? "(none)" });
    expect(res.body.totals.visits).toBe(loc.visits);
    // Default (all traffic) drill-down is unchanged.
    expect((await get(token, "/api/admin/reports/traffic-details", { metric: "visits", step: "product" })).body.totals.visitors).toBe(5);
    expect((await details({ step: "product", traffic: "bots" })).status).toBe(400);
  });

  it("10. the visitor tiles' View Details list follows the switch too", async () => {
    const token = await ownerToken();
    await seed();
    const human = await report(token, { traffic: "human" });
    const log = (q) => get(token, "/api/admin/visits", { traffic: "human", ...q });
    expect((await log({ view: "all" })).body.total).toBe(human.summary.totalVisits);
    expect((await log({ view: "unique" })).body.total).toBe(human.summary.uniqueVisitors);
    expect((await log({ view: "new" })).body.total + (await log({ view: "returning" })).body.total).toBe(7);
    expect((await get(token, "/api/admin/visits", { view: "all" })).body.total).toBe(11);
    expect((await log({ view: "all", traffic: "bots" })).status).toBe(400);
  });
});

describe("Backward compatibility, boundaries and mixed visitors (Step 2 additions)", () => {
  it("12. no traffic parameter gives exactly the traffic=all response", async () => {
    const token = await ownerToken();
    await seed();
    const plain = await report(token);
    const all = await report(token, { traffic: "all" });
    expect(plain).toEqual(all);
    // Existing fields keep their meaning; the new ones are additions.
    expect(Object.keys(plain.summary)).toEqual(expect.arrayContaining(["totalVisits", "uniqueVisitors", "newVisitors", "returningVisitors"]));
    expect(plain.locationBreakdown[0]).toEqual(expect.objectContaining({ country: expect.any(String), visits: expect.any(Number), uniqueVisitors: expect.any(Number), key: expect.any(Object) }));
  });

  it("13. counts follow the IST date range and are zeros (not missing) with no visits", async () => {
    const token = await ownerToken();
    expect((await report(token)).trafficQuality).toEqual({ mode: "all", allVisits: 0, allVisitors: 0, likelyAutomatedVisits: 0, likelyAutomatedVisitors: 0, humanVisits: 0, humanVisitors: 0 });
    await VISITS().insertMany([
      visit("tqB1", "/", { country: "JP", city: "", device: "Desktop" }, ist("2026-10-31", "23:59:00")), // before range
      visit("tqB2", "/", { country: "JP", city: "", device: "Desktop" }, ist("2026-11-01", "00:01:00")), // first minute
      visit("tqB3", "/", { country: "JP", city: "", device: "Desktop" }, ist("2026-11-30", "23:59:00")), // last minute
      visit("tqB4", "/", { country: "JP", city: "", device: "Desktop" }, ist("2026-12-01", "00:01:00")), // after range
    ]);
    expect((await report(token)).trafficQuality).toMatchObject({ likelyAutomatedVisits: 2, likelyAutomatedVisitors: 2, humanVisits: 0 });
  });

  it("14. a visitor with both kinds of visit counts once in human mode and also among likely-automated visitors", async () => {
    const token = await ownerToken();
    await seed();
    const { trafficQuality: q, summary } = await report(token);
    // tqM1 is in both groups, so the two visitor counts overlap by one.
    expect(q.likelyAutomatedVisitors + q.humanVisitors).toBe(summary.uniqueVisitors + 1);
    expect(q.likelyAutomatedVisits + q.humanVisits).toBe(summary.totalVisits);
    const human = await report(token, { traffic: "human" });
    const res = await get(token, "/api/admin/reports/traffic-details", { metric: "visits", traffic: "human", step: "visitors", export: 1 });
    expect(res.body.rows.map((r) => r.path)).toContain("/product/eee/five"); // tqM1's human visit
    // "/" was visited by tqH1 and tqH5 (human) and by tqM1 as likely automated.
    expect(res.body.rows.filter((r) => r.path === "/")).toHaveLength(2);
    expect(human.summary.uniqueVisitors).toBe(6);
  });
});

describe("Stable order (Step 3 gap M12)", () => {
  it("15. locations with the same visit count come in country, region, city order", async () => {
    const token = await ownerToken();
    // One human visit each (Mobile, city recorded), inserted in the REVERSE
    // of the expected order so the database's own order cannot pass.
    const places = [
      ["US", "NY", "New York"],
      ["IN", "UP", "Noida"],
      ["IN", "UP", "Agra"],
      ["IN", "DL", "New Delhi"],
      ["AU", "VIC", "Melbourne"],
      ["AU", "NSW", "Sydney"],
    ];
    await VISITS().insertMany(
      places.map(([country, region, city], i) => visit(`tqT${i}`, "/", { country, region, city, device: "Mobile" })),
    );
    const { locationBreakdown } = await report(token);
    expect(locationBreakdown.map((l) => [l.key.country, l.key.region, l.key.city])).toEqual([...places].reverse());
  });
});

describe("Privacy", () => {
  it("11. the new numbers carry no visitor IDs", async () => {
    const token = await ownerToken();
    await seed();
    for (const traffic of ["all", "human"]) {
      const body = JSON.stringify({ q: (await report(token, { traffic })).trafficQuality, l: (await report(token, { traffic })).locationBreakdown });
      for (const id of ["tqH1", "tqA1", "tqM1"]) expect(body, traffic).not.toContain(id);
    }
  });
});

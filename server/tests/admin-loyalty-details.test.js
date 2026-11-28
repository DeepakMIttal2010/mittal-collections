import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// SC-1: every Loyalty & Referral tile on the Reports page opens a detail
// list. GET /api/admin/reports/loyalty-details returns the rows behind a
// tile for the same date range the Reports page uses (startDate/endDate,
// IST calendar days), with pagination (25/50/100), sorting, search and an
// "export everything" mode capped at 5,000 rows. The rows must add up to
// exactly the number on the tile.
//
// Working decisions (owner, 2026-11-28; recommended defaults):
//   D2 export = all filtered rows, capped at 5,000, flagged when capped
//   D3 customer email/mobile only for Full Admin or staff with the
//      "customers" permission (names always shown)
//   D4 "now" tiles (Pending Now, Owed Now) are snapshots: no date filter
//
// Seed rows are inserted straight into the collections so createdAt can
// be set exactly.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import Role from "../models/Role.js";
import { createUser, signToken } from "./helpers.js";

const LT = () => mongoose.connection.collection("loyaltytransactions");
const ORDERS = () => mongoose.connection.collection("orders");
const USERS = () => mongoose.connection.collection("users");

const RANGE = { startDate: "2026-11-01", endDate: "2026-11-27" };
const IN = new Date("2026-11-10T06:00:00Z");
const BEFORE = new Date("2026-10-31T18:29:00Z"); // 23:59 IST on Oct 31
const AFTER = new Date("2026-11-27T18:31:00Z"); // 00:01 IST on Nov 28

let owner;
let token;
let customer;
let otherCustomer;

beforeEach(async () => {
  owner = await createUser({ role: "admin", name: "Owner Admin" });
  token = signToken(owner);
  customer = await createUser({ name: "Asha Verma", email: "asha.verma@example.com", mobile: "9811122233" });
  otherCustomer = await createUser({ name: "Ravi Kumar", email: "ravi.kumar@example.com", mobile: "9822233344" });
});

const tx = (fields) => ({
  user: customer._id,
  balanceAfter: 0,
  createdAt: IN,
  updatedAt: IN,
  ...fields,
});

const details = (query, auth = token) =>
  request(app)
    .get("/api/admin/reports/loyalty-details")
    .query({ ...RANGE, ...query })
    .set("Authorization", `Bearer ${auth}`);

const reportLoyalty = async () => {
  const res = await request(app).get("/api/admin/reports").query(RANGE).set("Authorization", `Bearer ${token}`);
  expect(res.status).toBe(200);
  return res.body.loyalty;
};

// One of everything, inside the range, plus decoys outside it.
const seedMixed = async () => {
  const orderId = new mongoose.Types.ObjectId();
  await LT().insertMany([
    tx({ type: "earned", source: "order", points: 120, order: orderId, description: "Points for order" }),
    tx({ type: "earned", source: "review", points: 25, description: "Review bonus" }),
    tx({ type: "earned", points: 20, description: "Bonus for an approved product review" }), // legacy review bonus
    tx({ type: "referral_bonus", source: "referral", points: 50, description: "Referral signup bonus" }),
    tx({ type: "referral_bonus", source: "referral", points: 100, user: otherCustomer._id, description: "Referral reward" }),
    tx({ type: "clawback", source: "order", points: -30, order: orderId, description: "Clawback" }),
    tx({ type: "debt_recovered", points: -10, description: "Debt recovered" }),
    tx({ type: "redeemed", source: "order", points: -40, order: orderId, description: "Redeemed on order" }),
    tx({ type: "expired", points: -15, description: "Expired" }),
    tx({ type: "refunded", source: "order", points: 40, order: orderId, description: "Refund of redeemed points" }),
    tx({ type: "earned", source: "order", points: 999, createdAt: BEFORE, description: "Outside (before)" }),
    tx({ type: "earned", source: "order", points: 888, createdAt: AFTER, description: "Outside (after)" }),
  ]);
  return { orderId };
};

describe("SC-1: access and validation", () => {
  it("1. refuses a request without a token (401) and staff without the Reports permission (403)", async () => {
    const anon = await request(app).get("/api/admin/reports/loyalty-details").query({ ...RANGE, metric: "earned" });
    expect(anon.status).toBe(401);

    const role = await Role.create({ name: "Orders Only", permissions: ["orders"], writeAccess: [] });
    const staff = await createUser({ role: "admin", adminRole: role._id });
    const res = await details({ metric: "earned" }, signToken(staff));
    expect(res.status).toBe(403);
  });

  it("2. rejects an unknown metric or a page size other than 25/50/100 (400)", async () => {
    expect((await details({ metric: "everything" })).status).toBe(400);
    expect((await details({ metric: "earned", limit: 500 })).status).toBe(400);
  });
});

describe("SC-1: rows add up to the tiles", () => {
  it("3. Points Earned lists earned + referral + clawback + debt rows in range only, and totals the tile", async () => {
    await seedMixed();
    const res = await details({ metric: "earned" });
    expect(res.status).toBe(200);

    const types = res.body.rows.map((r) => r.type).sort();
    expect(types).toEqual(["clawback", "debt_recovered", "earned", "earned", "earned", "referral_bonus", "referral_bonus"]);
    expect(res.body.rows.some((r) => r.points === 999 || r.points === 888)).toBe(false);
    expect(res.body.total).toBe(7);
    expect(res.body.totalPoints).toBe((await reportLoyalty()).pointsEarned);
    expect(res.body.snapshot).toBe(false);
  });

  it("4. every other range tile's total matches the Reports page number", async () => {
    await seedMixed();
    const loyalty = await reportLoyalty();
    const expected = {
      redeemed: loyalty.pointsRedeemed,
      expired: loyalty.pointsExpired,
      referralBonus: loyalty.referralPointsPaid,
      reviewBonus: loyalty.reviewBonusPoints,
      refunded: loyalty.pointsRefunded,
      clawedBack: loyalty.pointsClawedBack,
    };
    for (const [metric, value] of Object.entries(expected)) {
      const res = await details({ metric });
      expect(res.status, metric).toBe(200);
      expect(res.body.totalPoints, metric).toBe(value);
    }
    const conversions = await details({ metric: "referralConversions" });
    expect(conversions.body.total).toBe(loyalty.referralConversions);
  });

  it("5. Referral Signups lists referred customers who joined in range, with who referred them", async () => {
    await USERS().updateOne({ _id: otherCustomer._id }, { $set: { referredBy: customer._id, createdAt: IN } });
    const late = await createUser({ name: "Late Joiner" });
    await USERS().updateOne({ _id: late._id }, { $set: { referredBy: customer._id, createdAt: AFTER } });

    const res = await details({ metric: "referralSignups" });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe((await reportLoyalty()).referralSignups);
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0].customer.name).toBe("Ravi Kumar");
    expect(res.body.rows[0].referrer.name).toBe("Asha Verma");
  });

  it("6. Pending Now and Owed Now are snapshots: the date range doesn't apply (D4) and totals match", async () => {
    await ORDERS().insertOne({
      user: customer._id,
      orderStatus: "Delivered",
      pointsEarned: 60,
      pointsClawedBack: 10,
      pointsAvailableAt: new Date("2027-01-15T00:00:00Z"),
      totalPrice: 600,
      createdAt: BEFORE,
      updatedAt: BEFORE,
    });
    await USERS().updateOne({ _id: otherCustomer._id }, { $set: { loyaltyPointsOwed: 35 } });
    const loyalty = await reportLoyalty();

    const pending = await details({ metric: "pendingNow" });
    expect(pending.status).toBe(200);
    expect(pending.body.snapshot).toBe(true);
    expect(pending.body.totalPoints).toBe(loyalty.pointsPendingNow);
    expect(pending.body.rows).toHaveLength(1);

    const owed = await details({ metric: "owedNow" });
    expect(owed.body.snapshot).toBe(true);
    expect(owed.body.totalPoints).toBe(loyalty.pointsOwedNow);
    expect(owed.body.rows[0].customer.name).toBe("Ravi Kumar");
  });

  it("7. IST day boundaries: 23:59 IST before the start and 00:01 IST after the end are excluded", async () => {
    await LT().insertMany([
      tx({ type: "expired", points: -5, createdAt: BEFORE }),
      tx({ type: "expired", points: -6, createdAt: new Date("2026-10-31T18:31:00Z") }), // 00:01 IST Nov 1
      tx({ type: "expired", points: -7, createdAt: new Date("2026-11-27T18:29:00Z") }), // 23:59 IST Nov 27
      tx({ type: "expired", points: -8, createdAt: AFTER }),
    ]);
    const res = await details({ metric: "expired" });
    expect(res.body.rows.map((r) => r.points).sort((a, b) => a - b)).toEqual([-7, -6]);
  });
});

describe("SC-1: list controls", () => {
  const seedMany = (count) =>
    LT().insertMany(
      Array.from({ length: count }, (_, i) =>
        tx({
          type: "expired",
          points: -(i + 1),
          createdAt: new Date(IN.getTime() + i * 60000),
          description: `Expired batch ${i + 1}`,
        }),
      ),
    );

  it("8. pagination: 30 rows at 25 per page -> page 2 has 5; newest first by default", async () => {
    await seedMany(30);
    const first = await details({ metric: "expired", limit: 25, page: 1 });
    expect(first.body.total).toBe(30);
    expect(first.body.totalPages).toBe(2);
    expect(first.body.rows).toHaveLength(25);
    expect(first.body.rows[0].points).toBe(-30); // newest
    const second = await details({ metric: "expired", limit: 25, page: 2 });
    expect(second.body.rows).toHaveLength(5);
  });

  it("9. sorting by points, ascending", async () => {
    await seedMany(5);
    const res = await details({ metric: "expired", sort: "points", order: "asc" });
    expect(res.body.rows.map((r) => r.points)).toEqual([-5, -4, -3, -2, -1]);
  });

  it("10. search by customer name and by order ID", async () => {
    const { orderId } = await seedMixed();
    await LT().insertOne(tx({ type: "redeemed", points: -12, user: otherCustomer._id }));

    const byName = await details({ metric: "redeemed", search: "ravi" });
    expect(byName.body.rows).toHaveLength(1);
    expect(byName.body.rows[0].customer.name).toBe("Ravi Kumar");

    const byOrder = await details({ metric: "redeemed", search: String(orderId) });
    expect(byOrder.body.rows).toHaveLength(1);
    expect(String(byOrder.body.rows[0].order.id)).toBe(String(orderId));
  });

  it("11. export returns every filtered row, not one page, capped at 5,000 and flagged (D2)", async () => {
    await seedMany(60);
    const all = await details({ metric: "expired", export: 1, limit: 25, page: 2 });
    expect(all.status).toBe(200);
    expect(all.body.rows).toHaveLength(60);
    expect(all.body.truncated).toBe(false);

    await LT().deleteMany({});
    await seedMany(5001);
    const capped = await details({ metric: "expired", export: 1 });
    expect(capped.body.rows).toHaveLength(5000);
    expect(capped.body.total).toBe(5001);
    expect(capped.body.truncated).toBe(true);
  });
});

describe("SC-1: customer privacy (D3)", () => {
  it("12. email/mobile only for Full Admin or staff with the Customers permission; never for Reports-only staff", async () => {
    await seedMixed();

    const asOwner = await details({ metric: "redeemed" });
    expect(asOwner.body.piiAllowed).toBe(true);
    expect(asOwner.body.rows[0].customer).toMatchObject({ name: "Asha Verma", email: "asha.verma@example.com", mobile: "9811122233" });

    const reportsOnly = await Role.create({ name: "Reports Only", permissions: ["reports"], writeAccess: [] });
    const analyst = await createUser({ role: "admin", adminRole: reportsOnly._id });
    const limited = await details({ metric: "redeemed", export: 1 }, signToken(analyst));
    expect(limited.status).toBe(200);
    expect(limited.body.piiAllowed).toBe(false);
    expect(limited.body.rows[0].customer.name).toBe("Asha Verma");
    expect(limited.body.rows[0].customer).not.toHaveProperty("email");
    expect(limited.body.rows[0].customer).not.toHaveProperty("mobile");
    expect(JSON.stringify(limited.body)).not.toContain("9811122233");

    const withCustomers = await Role.create({ name: "Reports + Customers", permissions: ["reports", "customers"], writeAccess: [] });
    const manager = await createUser({ role: "admin", adminRole: withCustomers._id });
    const full = await details({ metric: "redeemed" }, signToken(manager));
    expect(full.body.rows[0].customer.mobile).toBe("9811122233");
  });
});

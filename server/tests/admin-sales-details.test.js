import { describe, it, expect, vi } from "vitest";
import request from "supertest";

// SC-2: the Revenue, Orders and Avg. Order Value tiles on the Reports page
// open detail lists. GET /api/admin/reports/sales-details:
//   metric=revenue -> one line per online sale (ship date), POS sale (sale
//     date) and refund (refund date, negative net). Lines come from the same
//     computeRevenue rules as the tile, so their net adds up to the tile to
//     the paisa; AOV = net / (online + POS lines), refunds not counted.
//   metric=orders  -> orders PLACED in range (createdAt), every status, like
//     the tile; optional status filter.
// Owner decisions D1-D9 (2026-11-29): type filter (online|pos|refund),
// status filter, 25/50/100 rows, export all up to 5,000, email/mobile only
// with the Customers permission, order links only with the Orders
// permission, search by full/partial order ID or customer name, and
// computeRevenue's existing output unchanged when the new option isn't used.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import Order from "../models/Order.js";
import OfflineSale from "../models/OfflineSale.js";
import ReturnRequest from "../models/ReturnRequest.js";
import Role from "../models/Role.js";
import { createUser, signToken, createProduct, createOrder } from "./helpers.js";

const RANGE = { startDate: "2026-09-01", endDate: "2026-09-30" };
const ist = (day, time = "12:00:00") => new Date(`${day}T${time}+05:30`);
const history = (...steps) => steps.map(([status, day, time]) => ({ status, changedAt: ist(day, time) }));

const ownerToken = async () => signToken(await createUser({ role: "admin", name: "Owner Admin" }));
const staffToken = async (permissions) => {
  const role = await Role.create({ name: `Role ${permissions.join("+")} ${Math.random()}`, permissions, writeAccess: [] });
  return signToken(await createUser({ role: "admin", adminRole: role._id }));
};

const details = (token, query) =>
  request(app)
    .get("/api/admin/reports/sales-details")
    .query({ ...RANGE, ...query })
    .set("Authorization", `Bearer ${token}`);

const report = async (token) => {
  const res = await request(app).get("/api/admin/reports").query(RANGE).set("Authorization", `Bearer ${token}`);
  expect(res.status).toBe(200);
  return res.body.summary;
};

let customerCounter = 0;
const order = async ({ price, createdDay, customer, ...overrides }) => {
  customerCounter += 1;
  const user = await createUser({
    name: customer || `Customer ${customerCounter}`,
    email: `sc2-customer-${customerCounter}@example.com`,
  });
  const product = await createProduct({ price, stock: 5 });
  const doc = await createOrder({
    user,
    products: [product],
    overrides: {
      totalPrice: price,
      orderItems: [{ product: product._id, name: product.name, image: product.image, price, quantity: 1, size: "" }],
      ...overrides,
    },
  });
  await Order.collection.updateOne({ _id: doc._id }, { $set: { createdAt: ist(createdDay, "10:00:00") } });
  return { order: await Order.findById(doc._id), product, user };
};

const pos = async ({ day, subtotal, discount = 0, ...overrides }) => {
  const seller = await createUser({ role: "admin" });
  const product = await createProduct({ price: subtotal });
  const doc = await OfflineSale.create({
    items: [{ product: product._id, productName: product.name, quantity: 1, unitPrice: subtotal, originalPrice: subtotal, subtotal }],
    discountAmount: discount,
    totalAmount: subtotal - discount,
    paymentMethod: "Cash",
    soldBy: seller._id,
    customerName: "Walk-in Buyer",
    ...overrides,
  });
  await OfflineSale.collection.updateOne({ _id: doc._id }, { $set: { createdAt: ist(day, "11:00:00") } });
  return doc;
};

const refund = async ({ order: o, product, user, day, amount }) => {
  await ReturnRequest.create({
    order: o._id,
    user: user._id,
    product: product._id,
    productName: product.name,
    quantity: 1,
    reason: "Defect",
    status: "Refunded",
    stockRestored: true,
    refundedAt: ist(day, "15:00:00"),
  });
  await Order.updateOne({ _id: o._id }, { $inc: { refundedAmount: amount } });
};

// The PR-5 mixed month, plus decoys outside the rules.
const seedSeptember = async () => {
  const o1 = await order({
    price: 1000, createdDay: "2026-09-01", customer: "Asha Verma", totalPrice: 970, deliveryFee: 40, codCharge: 30, discountAmount: 100,
    paymentMethod: "COD", orderStatus: "Shipped", statusHistory: history(["Pending", "2026-09-01"], ["Shipped", "2026-09-05"]),
  });
  const o2 = await order({
    price: 500, createdDay: "2026-09-02", totalPrice: 450, pointsDiscount: 50, paymentMethod: "Razorpay", isPaid: true,
    orderStatus: "Delivered", statusHistory: history(["Pending", "2026-09-02"], ["Shipped", "2026-09-08"], ["Delivered", "2026-09-11"]),
  });
  // Shipped before the range: not September revenue.
  await order({ price: 300, createdDay: "2026-08-28", orderStatus: "Shipped", statusHistory: history(["Pending", "2026-08-28"], ["Shipped", "2026-08-30"]) });
  // Placed in range but not sold.
  await order({ price: 800, createdDay: "2026-09-06", orderStatus: "Pending", statusHistory: history(["Pending", "2026-09-06"]) });
  await order({ price: 650, createdDay: "2026-09-07", orderStatus: "Cancelled", statusHistory: history(["Pending", "2026-09-07"], ["Cancelled", "2026-09-07"]) });
  // Shipped in range but soft-deleted: excluded from revenue.
  await order({ price: 400, createdDay: "2026-09-08", orderStatus: "Shipped", isActive: false, statusHistory: history(["Pending", "2026-09-08"], ["Shipped", "2026-09-10"]) });
  await pos({ day: "2026-09-15", subtotal: 600, discount: 50 });
  await pos({ day: "2026-09-16", subtotal: 999, voided: true, voidedAt: ist("2026-09-17") });
  const o6 = await order({ price: 600, createdDay: "2026-08-20", orderStatus: "Delivered", statusHistory: history(["Pending", "2026-08-20"], ["Shipped", "2026-08-22"], ["Delivered", "2026-08-25"]) });
  await refund({ ...o6, day: "2026-09-20", amount: 600 }); // refund in range
  await refund({ ...o1, day: "2026-10-03", amount: 900 }); // refund after the range
  return { o1, o2, o6 };
};

describe("SC-2: access and validation", () => {
  it("1. 401 without a token, 403 for staff without the Reports permission", async () => {
    const anon = await request(app).get("/api/admin/reports/sales-details").query({ ...RANGE, metric: "revenue" });
    expect(anon.status).toBe(401);
    expect((await details(await staffToken(["orders"]), { metric: "revenue" })).status).toBe(403);
  });

  it("2. 400 for an unknown metric, page size or type", async () => {
    const token = await ownerToken();
    expect((await details(token, { metric: "profit" })).status).toBe(400);
    expect((await details(token, { metric: "revenue", limit: 10 })).status).toBe(400);
    expect((await details(token, { metric: "revenue", type: "gift" })).status).toBe(400);
  });
});

describe("SC-2: revenue lines reconcile with the tile", () => {
  it("3. the lines' net adds up to the Revenue tile to the paisa, with the tile's inclusions and exclusions", async () => {
    const token = await ownerToken();
    await seedSeptember();
    const res = await details(token, { metric: "revenue", export: 1 });
    expect(res.status).toBe(200);
    const summary = await report(token);

    expect(res.body.totals.net).toBe(summary.totalRevenue);
    const kinds = res.body.rows.map((r) => r.kind).sort();
    expect(kinds).toEqual(["online", "online", "pos", "refund"]);
    const paise = res.body.rows.reduce((sum, r) => sum + Math.round(r.net * 100), 0);
    expect(paise).toBe(Math.round(summary.totalRevenue * 100));
  });

  it("4. each line's figures: online net = sales + delivery - discount, POS net = amount paid, refund net negative", async () => {
    const token = await ownerToken();
    const { o1 } = await seedSeptember();
    const res = await details(token, { metric: "revenue", export: 1 });
    const online = res.body.rows.find((r) => r.orderId === String(o1.order._id));
    expect(online).toMatchObject({ kind: "online", sales: 1000, delivery: 70, discount: 100, net: 970 });
    expect(new Date(online.date).toISOString()).toBe(ist("2026-09-05").toISOString()); // ship date
    const posLine = res.body.rows.find((r) => r.kind === "pos");
    expect(posLine).toMatchObject({ sales: 600, discount: 50, net: 550 });
    const refundLine = res.body.rows.find((r) => r.kind === "refund");
    expect(refundLine.net).toBeLessThan(0);
  });

  it("5. AOV = net / (online + POS lines); refunds aren't counted, and it matches the tile", async () => {
    const token = await ownerToken();
    await seedSeptember();
    const res = await details(token, { metric: "revenue" });
    const summary = await report(token);
    expect(res.body.totals.salesCount).toBe(3); // 2 online + 1 POS
    expect(res.body.totals.aov).toBeCloseTo(summary.avgOrderValue, 6);
  });

  it("6. the type filter narrows the list to one kind", async () => {
    const token = await ownerToken();
    await seedSeptember();
    const refunds = await details(token, { metric: "revenue", type: "refund" });
    expect(refunds.body.rows.map((r) => r.kind)).toEqual(["refund"]);
    expect(refunds.body.total).toBe(1);
    const posOnly = await details(token, { metric: "revenue", type: "pos" });
    expect(posOnly.body.rows.every((r) => r.kind === "pos")).toBe(true);
  });

  it("7. computeRevenue keeps its old output unless the new option is asked for (D5)", async () => {
    await seedSeptember();
    const { computeRevenue } = await import("../utils/revenue.js");
    const range = { since: ist("2026-09-01", "00:00:00"), until: new Date("2026-09-30T23:59:59.999+05:30") };
    const plain = await computeRevenue(range);
    expect(plain).not.toHaveProperty("lines");
    const withLines = await computeRevenue({ ...range, includeLines: true });
    expect(withLines.totalRevenue).toBe(plain.totalRevenue);
    expect(Array.isArray(withLines.lines)).toBe(true);
    expect(withLines.lines).toHaveLength(4);
  });
});

describe("SC-2: orders placed", () => {
  it("8. the Orders list counts every order placed in range, any status, like the tile; status filter narrows it", async () => {
    const token = await ownerToken();
    await seedSeptember();
    const summary = await report(token);
    const all = await details(token, { metric: "orders" });
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(summary.totalOrders);
    expect(all.body.rows.map((r) => r.status).sort()).toEqual(["Cancelled", "Delivered", "Pending", "Shipped", "Shipped"]);

    const cancelled = await details(token, { metric: "orders", status: "Cancelled" });
    expect(cancelled.body.total).toBe(1);
    expect(cancelled.body.rows[0].status).toBe("Cancelled");
  });

  it("9. IST day boundaries apply to placed dates and ship dates", async () => {
    const token = await ownerToken();
    const late = await order({ price: 200, createdDay: "2026-09-30", orderStatus: "Shipped", statusHistory: history(["Pending", "2026-09-30"], ["Shipped", "2026-09-30", "23:59:00"]) });
    await Order.collection.updateOne({ _id: late.order._id }, { $set: { createdAt: ist("2026-09-30", "23:59:00") } });
    const next = await order({ price: 300, createdDay: "2026-10-01", orderStatus: "Shipped", statusHistory: history(["Pending", "2026-10-01"], ["Shipped", "2026-10-01", "00:01:00"]) });
    await Order.collection.updateOne({ _id: next.order._id }, { $set: { createdAt: ist("2026-10-01", "00:01:00") } });

    const orders = await details(token, { metric: "orders" });
    expect(orders.body.rows.map((r) => r.orderId)).toEqual([String(late.order._id)]);
    const revenue = await details(token, { metric: "revenue" });
    expect(revenue.body.rows.map((r) => r.orderId)).toEqual([String(late.order._id)]);
  });
});

describe("SC-2: list controls", () => {
  it("10. pagination (newest first) and sorting by amount", async () => {
    const token = await ownerToken();
    for (let i = 1; i <= 27; i += 1) {
      const day = `2026-09-${String(i).padStart(2, "0")}`;
      await order({ price: 100 + i, createdDay: day, orderStatus: "Pending", statusHistory: history(["Pending", day]) });
    }
    const first = await details(token, { metric: "orders", limit: 25, page: 1 });
    expect(first.body.total).toBe(27);
    expect(first.body.totalPages).toBe(2);
    expect(first.body.rows[0].total).toBe(127); // newest
    expect((await details(token, { metric: "orders", limit: 25, page: 2 })).body.rows).toHaveLength(2);
    const cheapest = await details(token, { metric: "orders", sort: "amount", order: "asc" });
    expect(cheapest.body.rows[0].total).toBe(101);
  });

  it("11. search by partial order ID and by customer name", async () => {
    const token = await ownerToken();
    const { o1 } = await seedSeptember();
    const id = String(o1.order._id);
    const byId = await details(token, { metric: "orders", search: id.slice(-6) });
    expect(byId.body.rows.map((r) => r.orderId)).toEqual([id]);
    const byName = await details(token, { metric: "revenue", search: "asha" });
    expect(byName.body.rows.every((r) => r.orderId === id)).toBe(true);
    expect(byName.body.rows.length).toBeGreaterThan(0);
  });

  it("12. export returns every filtered row, capped at 5,000 and flagged", async () => {
    const token = await ownerToken();
    const user = await createUser();
    const at = ist("2026-09-10");
    await Order.collection.insertMany(
      Array.from({ length: 5001 }, () => ({ user: user._id, orderStatus: "Pending", totalPrice: 100, paymentMethod: "COD", createdAt: at, updatedAt: at })),
    );
    const res = await details(token, { metric: "orders", export: 1, limit: 25, page: 2 });
    expect(res.body.rows).toHaveLength(5000);
    expect(res.body.total).toBe(5001);
    expect(res.body.truncated).toBe(true);
  });
});

describe("SC-2: privacy and links (D7/D8)", () => {
  it("13. email/mobile only with the Customers permission; never in a Reports-only response or export", async () => {
    await seedSeptember();
    const owner = await details(await ownerToken(), { metric: "orders" });
    expect(owner.body.piiAllowed).toBe(true);
    const asha = owner.body.rows.find((r) => r.customer?.name === "Asha Verma");
    expect(asha.customer.email).toMatch(/^sc2-customer-\d+@example\.com$/);

    const limited = await details(await staffToken(["reports"]), { metric: "orders", export: 1 });
    expect(limited.status).toBe(200);
    expect(limited.body.piiAllowed).toBe(false);
    for (const row of limited.body.rows) {
      expect(row.customer).not.toHaveProperty("email");
      expect(row.customer).not.toHaveProperty("mobile");
    }
    expect(JSON.stringify(limited.body)).not.toMatch(/sc2-customer-\d+@example\.com/);
  });

  it("14. order links are offered only to viewers with the Orders permission", async () => {
    await seedSeptember();
    expect((await details(await ownerToken(), { metric: "revenue" })).body.orderLinks).toBe(true);
    expect((await details(await staffToken(["reports"]), { metric: "revenue" })).body.orderLinks).toBe(false);
    expect((await details(await staffToken(["reports", "orders"]), { metric: "revenue" })).body.orderLinks).toBe(true);
  });
});

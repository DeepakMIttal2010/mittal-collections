import { describe, it, expect, vi } from "vitest";
import request from "supertest";

// SC-3a: the Top Selling Products and Revenue by Category sections on the
// Reports page open order-item lists. GET /api/admin/reports/sales-details
// ?metric=items&productId=... | &categoryId=... (or categoryId=none for
// "Uncategorized"). Basis = the sections' own (D2): items of online orders
// that count as sold in the range (ship date), price x quantity before
// discounts, POS not included. The list's totals must equal the number the
// section shows for that row -- one server-side calculation for both (owner
// condition 1). Same permissions as SC-2: email/phone only with Customers,
// order links only with Orders; export obeys the same filters.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import OfflineSale from "../models/OfflineSale.js";
import Role from "../models/Role.js";
import { createUser, signToken, createProduct, createOrder, createCategory } from "./helpers.js";

const RANGE = { startDate: "2026-09-01", endDate: "2026-09-30" };
const ist = (day, time = "12:00:00") => new Date(`${day}T${time}+05:30`);
const history = (...steps) => steps.map(([status, day, time]) => ({ status, changedAt: ist(day, time) }));

const ownerToken = async () => signToken(await createUser({ role: "admin" }));
const staffToken = async (permissions) => {
  const role = await Role.create({ name: `Role ${permissions.join("+")} ${Math.random()}`, permissions, writeAccess: [] });
  return signToken(await createUser({ role: "admin", adminRole: role._id }));
};

const items = (token, query) =>
  request(app)
    .get("/api/admin/reports/sales-details")
    .query({ ...RANGE, metric: "items", ...query })
    .set("Authorization", `Bearer ${token}`);

const report = async (token) => {
  const res = await request(app).get("/api/admin/reports").query(RANGE).set("Authorization", `Bearer ${token}`);
  expect(res.status).toBe(200);
  return res.body;
};

let customerCounter = 0;
// lines: [{ product, price, quantity }]
const order = async ({ lines, createdDay, customer, ...overrides }) => {
  customerCounter += 1;
  const user = await createUser({ name: customer || `Buyer ${customerCounter}`, email: `sc3a-buyer-${customerCounter}@example.com` });
  const doc = await createOrder({
    user,
    products: lines.map((l) => l.product),
    overrides: {
      totalPrice: lines.reduce((s, l) => s + l.price * l.quantity, 0),
      orderItems: lines.map((l) => ({ product: l.product._id, name: l.product.name, image: l.product.image, price: l.price, quantity: l.quantity, size: "" })),
      ...overrides,
    },
  });
  await Order.collection.updateOne({ _id: doc._id }, { $set: { createdAt: ist(createdDay, "10:00:00") } });
  return Order.findById(doc._id);
};

const shipped = (day) => ({ orderStatus: "Shipped", statusHistory: history(["Pending", day], ["Shipped", day, "16:00:00"]) });

const seed = async () => {
  const comforters = await createCategory({ name: "Comforters" });
  const curtains = await createCategory({ name: "Curtains" });
  const tulip = await createProduct({ name: "Tulip Comforter", price: 500, category: comforters._id });
  const lily = await createProduct({ name: "Lily Comforter", price: 300, category: comforters._id });
  const velvet = await createProduct({ name: "Velvet Curtain", price: 700, category: curtains._id });
  const gone = await createProduct({ name: "Old Doormat", price: 200, category: curtains._id });

  const o1 = await order({ createdDay: "2026-09-03", customer: "Asha Verma", lines: [{ product: tulip, price: 500, quantity: 2 }, { product: velvet, price: 700, quantity: 1 }], ...shipped("2026-09-04") });
  const o2 = await order({ createdDay: "2026-09-05", lines: [{ product: tulip, price: 480, quantity: 1 }, { product: lily, price: 300, quantity: 1 }], orderStatus: "Delivered", statusHistory: history(["Pending", "2026-09-05"], ["Shipped", "2026-09-06"], ["Delivered", "2026-09-08"]) });
  // Not sold in range: pending, cancelled, soft-deleted, shipped before the range.
  await order({ createdDay: "2026-09-07", lines: [{ product: tulip, price: 500, quantity: 3 }], orderStatus: "Pending", statusHistory: history(["Pending", "2026-09-07"]) });
  await order({ createdDay: "2026-09-08", lines: [{ product: tulip, price: 500, quantity: 1 }], orderStatus: "Cancelled", statusHistory: history(["Pending", "2026-09-08"], ["Cancelled", "2026-09-08"]) });
  await order({ createdDay: "2026-09-09", lines: [{ product: tulip, price: 500, quantity: 1 }], isActive: false, ...shipped("2026-09-10") });
  await order({ createdDay: "2026-08-25", lines: [{ product: tulip, price: 500, quantity: 1 }], ...shipped("2026-08-27") });
  // A product deleted after it sold -> the section's "Uncategorized".
  const o3 = await order({ createdDay: "2026-09-12", lines: [{ product: gone, price: 200, quantity: 2 }], ...shipped("2026-09-13") });
  await Product.collection.deleteOne({ _id: gone._id });
  // POS sale of the same product: not part of these sections.
  const seller = await createUser({ role: "admin" });
  await OfflineSale.create({
    items: [{ product: tulip._id, productName: tulip.name, quantity: 1, unitPrice: 500, originalPrice: 500, subtotal: 500 }],
    totalAmount: 500, paymentMethod: "Cash", soldBy: seller._id,
  });
  await OfflineSale.collection.updateMany({}, { $set: { createdAt: ist("2026-09-15") } });

  return { comforters, curtains, tulip, lily, velvet, gone, o1, o2, o3 };
};

describe("SC-3a: validation", () => {
  it("1. 400 for a product or category ID that isn't an ObjectId (categoryId=none is allowed)", async () => {
    const token = await ownerToken();
    expect((await items(token, { productId: "tulip" })).status).toBe(400);
    expect((await items(token, { categoryId: "comforters" })).status).toBe(400);
    expect((await items(token, { categoryId: "none" })).status).toBe(200);
  });
});

describe("SC-3a: Top Selling Products drill-down", () => {
  it("2. a product's lines are its items in orders sold in range only, and total its section row (revenue and units)", async () => {
    const token = await ownerToken();
    const { tulip, o1, o2 } = await seed();
    const res = await items(token, { productId: String(tulip._id), export: 1 });
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r) => r.orderId).sort()).toEqual([String(o1._id), String(o2._id)].sort());

    const row = (await report(token)).topProducts.find((p) => String(p._id) === String(tulip._id));
    expect(res.body.totals.revenue).toBe(row.revenue); // 500x2 + 480x1
    expect(res.body.totals.units).toBe(row.unitsSold);
    expect(res.body.totals.revenue).toBe(1480);
  });

  it("3. a line shows the item, not the whole order: quantity, unit price, line total and the ship date", async () => {
    const token = await ownerToken();
    const { tulip, o1 } = await seed();
    const res = await items(token, { productId: String(tulip._id) });
    const line = res.body.rows.find((r) => r.orderId === String(o1._id));
    expect(line).toMatchObject({ productName: "Tulip Comforter", quantity: 2, unitPrice: 500, lineTotal: 1000 });
    expect(new Date(line.date).toISOString()).toBe(ist("2026-09-04", "16:00:00").toISOString());
  });

  it("4. every Top Selling Products row reconciles with its drill-down", async () => {
    const token = await ownerToken();
    await seed();
    const { topProducts } = await report(token);
    expect(topProducts.length).toBeGreaterThan(2);
    for (const p of topProducts) {
      const res = await items(token, { productId: String(p._id) });
      expect(res.body.totals.revenue, p.name).toBe(p.revenue);
      expect(res.body.totals.units, p.name).toBe(p.unitsSold);
    }
  });
});

describe("SC-3a: Revenue by Category drill-down", () => {
  it("5. a category's lines cover all its products' items and total its section row", async () => {
    const token = await ownerToken();
    const { comforters } = await seed();
    const res = await items(token, { categoryId: String(comforters._id), export: 1 });
    expect(res.body.rows.map((r) => r.productName).sort()).toEqual(["Lily Comforter", "Tulip Comforter", "Tulip Comforter"]);
    const row = (await report(token)).revenueByCategory.find((c) => String(c._id) === String(comforters._id));
    expect(res.body.totals.revenue).toBe(row.revenue);
    expect(res.body.totals.revenue).toBe(1780);
  });

  it("6. categoryId=none matches the section's 'Uncategorized' row (a product deleted after it sold)", async () => {
    const token = await ownerToken();
    const { o3 } = await seed();
    const res = await items(token, { categoryId: "none" });
    expect(res.body.rows.map((r) => r.orderId)).toEqual([String(o3._id)]);
    const row = (await report(token)).revenueByCategory.find((c) => c.name === "Uncategorized");
    expect(res.body.totals.revenue).toBe(row.revenue);
  });

  it("7. every Revenue by Category row reconciles with its drill-down", async () => {
    const token = await ownerToken();
    await seed();
    const { revenueByCategory } = await report(token);
    for (const c of revenueByCategory) {
      const res = await items(token, { categoryId: c._id ? String(c._id) : "none" });
      expect(res.body.totals.revenue, c.name).toBe(c.revenue);
    }
  });
});

describe("SC-3a: list controls and privacy", () => {
  it("8. pagination and export: page 2 of 25-per-page, export returns all filtered lines", async () => {
    const token = await ownerToken();
    const cat = await createCategory({ name: "Bulk" });
    const p = await createProduct({ name: "Bulk Mat", price: 100, category: cat._id });
    for (let i = 1; i <= 27; i += 1) {
      const day = `2026-09-${String(i).padStart(2, "0")}`;
      await order({ createdDay: day, lines: [{ product: p, price: 100, quantity: 1 }], ...shipped(day) });
    }
    const second = await items(token, { productId: String(p._id), limit: 25, page: 2 });
    expect(second.body.total).toBe(27);
    expect(second.body.rows).toHaveLength(2);
    const all = await items(token, { productId: String(p._id), export: 1 });
    expect(all.body.rows).toHaveLength(27);
    expect(all.body.totals.revenue).toBe(2700);
  });

  it("9. Reports-only staff: no email/phone and no order links, on screen and in export", async () => {
    const { tulip } = await seed();
    const limited = await items(await staffToken(["reports"]), { productId: String(tulip._id), export: 1 });
    expect(limited.status).toBe(200);
    expect(limited.body.piiAllowed).toBe(false);
    expect(limited.body.orderLinks).toBe(false);
    for (const row of limited.body.rows) {
      expect(row.customer).not.toHaveProperty("email");
      expect(row.customer).not.toHaveProperty("mobile");
    }
    expect(JSON.stringify(limited.body)).not.toMatch(/sc3a-buyer-\d+@example\.com/);
  });
});

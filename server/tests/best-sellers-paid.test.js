import { describe, it, expect } from "vitest";
import request from "supertest";

import "./setup.js";
import app from "../app.js";
import { createUser, createProduct, createOrder } from "./helpers.js";

// Merchandising audit 2026-11-28, Phase 0: GET /products/best-sellers
// counted every order that wasn't cancelled -- including unpaid Razorpay
// orders and COD orders never delivered -- with no time window and no
// minimum, so a single unpaid order could make a "best seller". It now
// counts only money actually received (a paid Razorpay order, or a
// delivered COD order) from the last 90 days, and lists a product only
// once at least 3 such units were sold.

const DAY = 24 * 60 * 60 * 1000;

const sell = (user, product, quantity, overrides) =>
  createOrder({
    user,
    products: [product],
    overrides: {
      orderItems: [{ product: product._id, name: product.name, price: product.price, quantity }],
      ...overrides,
    },
  });

const paidOnline = { paymentMethod: "Razorpay", isPaid: true, orderStatus: "Processing" };
const deliveredCod = { paymentMethod: "COD", orderStatus: "Delivered" };

const bestSellerNames = async () => {
  const res = await request(app).get("/api/products/best-sellers");
  expect(res.status).toBe(200);
  return res.body.products.map((p) => p.name);
};

describe("best-sellers count only paid sales", () => {
  it("B1 unpaid Razorpay orders are not sales", async () => {
    const user = await createUser();
    const product = await createProduct({ name: "Unpaid Item", stock: 50 });
    await sell(user, product, 5, { paymentMethod: "Razorpay", isPaid: false, orderStatus: "Pending" });
    expect(await bestSellerNames()).toEqual([]);
  });

  it("B2 COD orders not yet delivered are not sales", async () => {
    const user = await createUser();
    const product = await createProduct({ name: "Undelivered COD", stock: 50 });
    await sell(user, product, 5, { paymentMethod: "COD", orderStatus: "Shipped" });
    expect(await bestSellerNames()).toEqual([]);
  });

  it("B3 paid online and delivered COD units add up, most sold first", async () => {
    const user = await createUser();
    const a = await createProduct({ name: "Seller A", stock: 50 });
    const b = await createProduct({ name: "Seller B", stock: 50 });
    await sell(user, a, 2, paidOnline);
    await sell(user, a, 2, deliveredCod);
    await sell(user, b, 3, deliveredCod);
    expect(await bestSellerNames()).toEqual(["Seller A", "Seller B"]);
  });

  it("B4 fewer than 3 paid units is not enough to be listed", async () => {
    const user = await createUser();
    const product = await createProduct({ name: "Two Sold", stock: 50 });
    await sell(user, product, 2, paidOnline);
    expect(await bestSellerNames()).toEqual([]);
  });

  it("B5 sales older than 90 days do not count", async () => {
    const user = await createUser();
    const product = await createProduct({ name: "Old Seller", stock: 50 });
    await sell(user, product, 5, { ...deliveredCod, createdAt: new Date(Date.now() - 91 * DAY) });
    expect(await bestSellerNames()).toEqual([]);
  });

  it("B6 guard: a paid order later cancelled does not count", async () => {
    const user = await createUser();
    const product = await createProduct({ name: "Cancelled Paid", stock: 50 });
    await sell(user, product, 5, { paymentMethod: "Razorpay", isPaid: true, orderStatus: "Cancelled" });
    expect(await bestSellerNames()).toEqual([]);
  });
});

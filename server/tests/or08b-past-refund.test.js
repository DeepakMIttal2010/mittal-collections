import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("../config/mailer.js", () => ({ sendEmail }));

import "./setup-replset.js";
import app from "../app.js";
import Order from "../models/Order.js";
import Notification from "../models/Notification.js";
import { createUser, signToken, createProduct, seedSiteSettings } from "./helpers.js";

// OR-08 follow-up C′ (owner-approved 2026-11-29): a refund made in Razorpay
// before OR-08 existed (or weeks earlier) can be recorded with its real date
// and WITHOUT telling the customer now -- a late "refund initiated" email
// for money they already got would only confuse. Two optional inputs on
// PUT /orders/:id/refund-initiated (Full Admin only, as before):
//   refundedOn      "YYYY-MM-DD" -- the date the refund was issued (not in
//                    the future, not before the order); default = now
//   notifyCustomer  boolean, default true; false = no email, no notification,
//                    and later calls never send one either.

const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  sendEmail.mockReset().mockResolvedValue(undefined);
  await seedSiteSettings({ codCharge: 0 });
});

const makeOrder = async (overrides = {}) => {
  const customer = await createUser();
  const product = await createProduct({ stock: 5 });
  const createdAt = new Date("2026-10-29T16:33:42.833Z");
  const order = await Order.create({
    user: customer._id,
    orderItems: [{ product: product._id, name: product.name, image: product.image, price: 347, quantity: 1 }],
    shippingAddress: {
      fullName: "Test User",
      mobile: "9000000000",
      address: "123 Test Street",
      city: "Kochi",
      state: "Kerala",
      pincode: "682001",
    },
    paymentMethod: "Razorpay",
    razorpayOrderId: `order_or08b_${Date.now()}_${Math.random()}`,
    isPaid: true,
    paidAt: createdAt,
    totalPrice: 347,
    orderStatus: "Cancelled",
    cancelledAt: new Date("2026-10-31T05:15:17.090Z"),
    paymentReviewNeeded: false,
    paymentReviewReason: "paid_order_cancelled",
    statusHistory: [{ status: "Cancelled", changedAt: new Date() }],
    ...overrides,
  });
  await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt } });
  return { customer, order };
};

const markRefund = (token, order, body) =>
  request(app).put(`/api/orders/${order._id}/refund-initiated`).set("Authorization", `Bearer ${token}`).send(body);

const emailsTo = (email) => sendEmail.mock.calls.map(([m]) => m).filter((m) => m.to === email);

describe("OR-08 C′: record a past refund without telling the customer now", () => {
  it("P1 refundedOn + notifyCustomer:false -> real date saved, no email, no notification", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    const res = await markRefund(signToken(admin), order, {
      amount: 347,
      reference: "rfnd_TuP12NRINwJO3W",
      refundedOn: "2026-10-31",
      notifyCustomer: false,
    });
    expect(res.status).toBe(200);
    expect(res.body.emailSent).toBe(false);
    const saved = await Order.findById(order._id).lean();
    expect(saved.refundAmount).toBe(347);
    expect(saved.refundReference).toBe("rfnd_TuP12NRINwJO3W");
    // The date recorded is 31 Oct (IST), not today.
    expect(saved.refundInitiatedAt.toISOString().slice(0, 10)).toBe("2026-10-31");
    expect(saved.refundEmailSkippedAt).toBeTruthy();
    expect(saved.refundEmailSentAt).toBeFalsy();
    await new Promise((r) => setTimeout(r, 300));
    expect(emailsTo(customer.email)).toHaveLength(0);
    expect(await Notification.countDocuments({ user: customer._id })).toBe(0);
  });

  it("P2 once recorded without email, marking again never sends one", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 347, refundedOn: "2026-10-31", notifyCustomer: false });
    const again = await markRefund(signToken(admin), order, { amount: 347 });
    expect(again.status).toBe(200);
    expect(again.body.alreadyMarked).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(emailsTo(customer.email)).toHaveLength(0);
  });

  it("P3 refundedOn must be a real YYYY-MM-DD date, not in the future, not before the order", async () => {
    const admin = await createUser({ role: "admin" });
    const { order } = await makeOrder();
    const tomorrow = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
    for (const refundedOn of ["2026-13-01", "31-10-2026", "yesterday", tomorrow, "2026-10-01", 20261031]) {
      const res = await markRefund(signToken(admin), order, { amount: 347, refundedOn, notifyCustomer: false });
      expect(res.status).toBe(400);
    }
    expect((await Order.findById(order._id).lean()).refundInitiatedAt).toBeFalsy();
  });

  it("P4 notifyCustomer, when sent, must be true or false", async () => {
    const admin = await createUser({ role: "admin" });
    const { order } = await makeOrder();
    const res = await markRefund(signToken(admin), order, { amount: 347, notifyCustomer: "no" });
    expect(res.status).toBe(400);
  });

  it("P5 guard: without the new inputs it behaves as before (today's date, email sent)", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    const res = await markRefund(signToken(admin), order, { amount: 347 });
    expect(res.status).toBe(200);
    expect(res.body.emailSent).toBe(true);
    const saved = await Order.findById(order._id).lean();
    expect(Date.now() - new Date(saved.refundInitiatedAt).getTime()).toBeLessThan(60 * 1000);
    expect(emailsTo(customer.email)).toHaveLength(1);
  });

  it("P6 a past date with the email allowed: real date saved and the customer is told", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    const res = await markRefund(signToken(admin), order, { amount: 347, refundedOn: "2026-10-31" });
    expect(res.status).toBe(200);
    expect((await Order.findById(order._id).lean()).refundInitiatedAt.toISOString().slice(0, 10)).toBe("2026-10-31");
    expect(emailsTo(customer.email)).toHaveLength(1);
  });

  it("P7 the customer sees the amount and date, never refundEmailSkippedAt", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 347, refundedOn: "2026-10-31", notifyCustomer: false });
    const res = await request(app).get(`/api/orders/${order._id}`).set("Authorization", `Bearer ${signToken(customer)}`);
    expect(res.body.order.refundAmount).toBe(347);
    expect(res.body.order.refundInitiatedAt.slice(0, 10)).toBe("2026-10-31");
    expect(res.body.order).not.toHaveProperty("refundEmailSkippedAt");
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("../config/mailer.js", () => ({ sendEmail }));

import "./setup-replset.js";
import app from "../app.js";
import Order from "../models/Order.js";
import Role from "../models/Role.js";
import Notification from "../models/Notification.js";
import { createUser, signToken, createProduct, seedSiteSettings } from "./helpers.js";

// My Orders -> Cancel/Return audit 2026-11-27, OR-08 (decisions final 2026-11-29).
// A cancelled order the customer had paid for online said nothing about the
// money: the email only mentioned coupon/points, My Orders only "cancelled".
// Now:
// - the cancellation email for a paid order says the refund is initiated
//   within 1-2 days and reaches the original payment method within 5-7
//   business days (a COD/unpaid order gets no refund wording);
// - a Full Admin marks "refund initiated" with the amount actually refunded
//   in Razorpay; the customer gets a second email with that amount and My
//   Orders shows it; an open "paid_order_cancelled" payment review closes.

const PAID_CANCEL_EN = "As you paid online, we will initiate your refund within 1–2 days.";
const COUPON_EN = "If you used loyalty points or a first-order coupon on this order, they're available in your account again.";

beforeEach(async () => {
  sendEmail.mockReset().mockResolvedValue(undefined);
  await seedSiteSettings({ codCharge: 0 });
});

let roleCounter = 0;
const staffUser = async () => {
  roleCounter += 1;
  const role = await Role.create({ name: `OR08 Role ${roleCounter}`, permissions: ["orders"], writeAccess: ["orders:modified"] });
  return createUser({ role: "admin", adminRole: role._id });
};

const makeOrder = async (overrides = {}) => {
  const customer = await createUser();
  const product = await createProduct({ stock: 5 });
  const order = await Order.create({
    user: customer._id,
    orderItems: [{ product: product._id, name: product.name, image: product.image, price: 999, quantity: 1 }],
    shippingAddress: {
      fullName: "Test User",
      mobile: "9000000000",
      address: "123 Test Street",
      city: "Ghaziabad",
      state: "Uttar Pradesh",
      pincode: "201001",
    },
    paymentMethod: "Razorpay",
    razorpayOrderId: `order_or08_${Date.now()}_${Math.random()}`,
    isPaid: true,
    paidAt: new Date(),
    totalPrice: 999,
    orderStatus: "Cancelled",
    cancelledAt: new Date(),
    paymentReviewNeeded: true,
    paymentReviewReason: "paid_order_cancelled",
    statusHistory: [{ status: "Cancelled", changedAt: new Date() }],
    ...overrides,
  });
  return { customer, order };
};

const markRefund = (token, order, body) =>
  request(app).put(`/api/orders/${order._id}/refund-initiated`).set("Authorization", `Bearer ${token}`).send(body);

const emailsTo = (email) => sendEmail.mock.calls.map(([m]) => m).filter((m) => m.to === email);

describe("OR-08: cancellation email wording", () => {
  it("C1 a paid order's cancellation email explains the refund (1-2 days, then 5-7 business days)", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder({ orderStatus: "Processing", paymentReviewNeeded: false, paymentReviewReason: undefined, statusHistory: [] });
    const res = await request(app).put(`/api/orders/${order._id}/status`).set("Authorization", `Bearer ${signToken(admin)}`).send({ status: "Cancelled", confirmPaidCancellation: true });
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(emailsTo(customer.email).length).toBeGreaterThan(0));
    const html = emailsTo(customer.email)[0].html;
    expect(html).toContain(PAID_CANCEL_EN);
    expect(html).toContain("within 5–7 business days");
    expect(html).toContain(COUPON_EN);
  });

  it("C2 a COD order's cancellation email has no refund wording", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder({
      paymentMethod: "COD",
      razorpayOrderId: undefined,
      isPaid: false,
      paidAt: undefined,
      orderStatus: "Processing",
      paymentReviewNeeded: false,
      paymentReviewReason: undefined,
      statusHistory: [],
    });
    const res = await request(app).put(`/api/orders/${order._id}/status`).set("Authorization", `Bearer ${signToken(admin)}`).send({ status: "Cancelled", confirmPaidCancellation: true });
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(emailsTo(customer.email).length).toBeGreaterThan(0));
    const html = emailsTo(customer.email)[0].html;
    expect(html).toContain(COUPON_EN);
    expect(html).not.toContain("refund");
  });
});

describe("OR-08: mark refund initiated", () => {
  it("M1 Full Admin marks it: amount saved, second email with the amount, notification, payment review closed", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    const res = await markRefund(signToken(admin), order, { amount: 999, reference: "rfnd_ABC123" });
    expect(res.status).toBe(200);
    expect(res.body.emailSent).toBe(true);
    const saved = await Order.findById(order._id).lean();
    expect(saved.refundAmount).toBe(999);
    expect(saved.refundInitiatedAt).toBeTruthy();
    expect(saved.refundReference).toBe("rfnd_ABC123");
    expect(saved.refundInitiatedBy).toBe(String(admin._id));
    expect(saved.refundEmailSentAt).toBeTruthy();
    expect(saved.paymentReviewNeeded).toBe(false);
    const mails = emailsTo(customer.email);
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe("Refund initiated for your order");
    expect(mails[0].html).toContain("₹999");
    expect(mails[0].html).toContain("within 5–7 business days");
    expect(await Notification.countDocuments({ user: customer._id })).toBe(1);
  });

  it("M2 a partial amount is allowed (up to 2 decimals)", async () => {
    const admin = await createUser({ role: "admin" });
    const { order } = await makeOrder();
    const res = await markRefund(signToken(admin), order, { amount: 499.5 });
    expect(res.status).toBe(200);
    expect((await Order.findById(order._id).lean()).refundAmount).toBe(499.5);
  });

  it("M3 restricted staff (even with orders write access) are refused", async () => {
    const staff = await staffUser();
    const { order } = await makeOrder();
    const res = await markRefund(signToken(staff), order, { amount: 999 });
    expect(res.status).toBe(403);
    expect((await Order.findById(order._id).lean()).refundInitiatedAt).toBeFalsy();
  });

  it("M4 only a cancelled, paid order can be marked", async () => {
    const admin = await createUser({ role: "admin" });
    const { order: cod } = await makeOrder({ paymentMethod: "COD", razorpayOrderId: undefined, isPaid: false, paidAt: undefined });
    const { order: active } = await makeOrder({ orderStatus: "Processing" });
    expect((await markRefund(signToken(admin), cod, { amount: 100 })).status).toBe(400);
    expect((await markRefund(signToken(admin), active, { amount: 100 })).status).toBe(400);
  });

  it("M5 amount must be a number above 0, at most the order total, with at most 2 decimals", async () => {
    const admin = await createUser({ role: "admin" });
    const { order } = await makeOrder();
    for (const amount of [0, -5, 1000, 10.555, "abc", null, undefined]) {
      const res = await markRefund(signToken(admin), order, { amount });
      expect(res.status).toBe(400);
    }
    const bad = await markRefund(signToken(admin), order, { amount: 100, reference: "not a refund id" });
    expect(bad.status).toBe(400);
    expect((await Order.findById(order._id).lean()).refundInitiatedAt).toBeFalsy();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("M6 marking again with the same amount changes nothing and sends no second email", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 999 });
    const again = await markRefund(signToken(admin), order, { amount: 999 });
    expect(again.status).toBe(200);
    expect(again.body.alreadyMarked).toBe(true);
    expect(emailsTo(customer.email)).toHaveLength(1);
  });

  it("M7 if the email failed, marking again with the same amount retries the email", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    sendEmail.mockRejectedValueOnce(new Error("smtp down"));
    const first = await markRefund(signToken(admin), order, { amount: 999 });
    expect(first.status).toBe(200);
    expect(first.body.emailSent).toBe(false);
    expect((await Order.findById(order._id).lean()).refundEmailSentAt).toBeFalsy();
    const retry = await markRefund(signToken(admin), order, { amount: 999 });
    expect(retry.status).toBe(200);
    expect(retry.body.emailSent).toBe(true);
    expect((await Order.findById(order._id).lean()).refundEmailSentAt).toBeTruthy();
    expect(emailsTo(customer.email)).toHaveLength(2);
    // The retry re-sends the email only; the in-app notification stays one.
    expect(await Notification.countDocuments({ user: customer._id })).toBe(1);
  });

  it("M8 a different amount after marking is refused (409)", async () => {
    const admin = await createUser({ role: "admin" });
    const { order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 999 });
    const res = await markRefund(signToken(admin), order, { amount: 500 });
    expect(res.status).toBe(409);
    expect((await Order.findById(order._id).lean()).refundAmount).toBe(999);
  });

  it("M9 two requests at once: marked once, one email", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    const results = await Promise.all([
      markRefund(signToken(admin), order, { amount: 999 }),
      markRefund(signToken(admin), order, { amount: 999 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 200]);
    expect(emailsTo(customer.email)).toHaveLength(1);
  });

  it("M10 guard: a payment review open for another reason is not closed", async () => {
    const admin = await createUser({ role: "admin" });
    const { order } = await makeOrder({ paymentReviewReason: "amount_mismatch" });
    await markRefund(signToken(admin), order, { amount: 999 });
    expect((await Order.findById(order._id).lean()).paymentReviewNeeded).toBe(true);
  });
});

describe("OR-08: in-app notifications in the customer's language, with the refund details", () => {
  it("N1 a Hindi-preferring customer gets the refund notification in Hindi, with the amount", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    await customer.updateOne({ preferredLanguage: "hi" });
    await markRefund(signToken(admin), order, { amount: 999 });
    await vi.waitFor(async () => expect(await Notification.countDocuments({ user: customer._id })).toBe(1));
    const note = await Notification.findOne({ user: customer._id }).lean();
    expect(note.title).toBe("आपके ऑर्डर का रिफंड शुरू कर दिया गया है");
    expect(note.message).toContain("₹999");
  });

  it("N1b an English customer gets it in English, with the amount", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 999 });
    await vi.waitFor(async () => expect(await Notification.countDocuments({ user: customer._id })).toBe(1));
    const note = await Notification.findOne({ user: customer._id }).lean();
    expect(note.title).toBe("Refund initiated for your order");
    expect(note.message).toContain("₹999");
  });

  it("N2 a paid order's cancellation notification says the refund comes within 1-2 days", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder({ orderStatus: "Processing", paymentReviewNeeded: false, paymentReviewReason: undefined, statusHistory: [] });
    await request(app)
      .put(`/api/orders/${order._id}/status`)
      .set("Authorization", `Bearer ${signToken(admin)}`)
      .send({ status: "Cancelled", confirmPaidCancellation: true });
    await vi.waitFor(async () => expect(await Notification.countDocuments({ user: customer._id })).toBeGreaterThan(0));
    const note = await Notification.findOne({ user: customer._id }).sort({ createdAt: -1 }).lean();
    expect(note.message).toContain("1–2 days");
  });
});

describe("OR-08: audit trail", () => {
  it("A1 the action is in the admin audit log (actor, route, order, field names -- never the values)", async () => {
    const AdminAuditLog = (await import("../models/AdminAuditLog.js")).default;
    const admin = await createUser({ role: "admin", name: "Owner Admin" });
    const { order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 999, reference: "rfnd_ABC123" });
    await vi.waitFor(async () => expect(await AdminAuditLog.countDocuments()).toBeGreaterThan(0));
    const entry = await AdminAuditLog.findOne({ entityId: String(order._id) }).lean();
    expect(entry.actor.id.toString()).toBe(String(admin._id));
    expect(entry.actor.fullAdmin).toBe(true);
    expect(entry.method).toBe("PUT");
    expect(entry.statusCode).toBe(200);
    expect(entry.fields.sort()).toEqual(["amount", "reference"]);
    expect(JSON.stringify(entry)).not.toContain("rfnd_ABC123");
  });
});

describe("OR-08: what the customer sees", () => {
  it("V1 My Orders shows the refund amount and date, never the internal fields", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 999, reference: "rfnd_ABC123" });
    const res = await request(app).get("/api/orders/myorders").set("Authorization", `Bearer ${signToken(customer)}`);
    const mine = res.body.orders.find((o) => o._id === String(order._id));
    expect(mine.refundAmount).toBe(999);
    expect(mine.refundInitiatedAt).toBeTruthy();
    expect(mine).not.toHaveProperty("refundReference");
    expect(mine).not.toHaveProperty("refundInitiatedBy");
    expect(mine).not.toHaveProperty("refundEmailSentAt");
    expect(mine).not.toHaveProperty("refundEmailClaimAt");
  });

  it("V2 the order page API (GET /orders/:id) hides the same internal fields", async () => {
    const admin = await createUser({ role: "admin" });
    const { customer, order } = await makeOrder();
    await markRefund(signToken(admin), order, { amount: 999, reference: "rfnd_ABC123" });
    const res = await request(app).get(`/api/orders/${order._id}`).set("Authorization", `Bearer ${signToken(customer)}`);
    expect(res.status).toBe(200);
    expect(res.body.order.refundAmount).toBe(999);
    expect(res.body.order.refundInitiatedAt).toBeTruthy();
    for (const field of ["refundReference", "refundInitiatedBy", "refundEmailSentAt", "refundEmailClaimAt"]) {
      expect(res.body.order).not.toHaveProperty(field);
    }
  });
});

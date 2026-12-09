import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";

// WhatsApp outreach, backend (owner-approved design v2, 2026-12-09).
// The admin clicks a WhatsApp link next to an abandoned cart or a customer;
// WhatsApp opens with a ready message and the admin presses Send there.
// NOTHING is sent by the server. The server only hands the FULL ADMIN the
// customer's WhatsApp-ready number and language:
//
//   GET /api/admin/abandoned-carts  each cart gets
//       whatsapp: { phone: "91XXXXXXXXXX", language: "en" | "hi" } | null
//       reminderEmailsOptOut: boolean
//     null for a guest cart and for a customer with no usable mobile.
//   GET /api/admin/customers        each customer gets
//       whatsapp: { phone, language } | null   (same rule)
//       activeOrders:    orders that are NOT Cancelled
//       cancelledOrders: orders that are Cancelled
//     totalOrders / totalSpent keep their meaning (they count every order).
//
// Restricted staff (a role with the "reports" / "customers" permission) still
// get the lists they always had, but NEVER the whatsapp field. The raw
// mobile number the lists already carry is not changed here.
// No new route; both stay read-only.

import "./setup.js";
import app from "../app.js";
import CartSnapshot from "../models/CartSnapshot.js";
import Role from "../models/Role.js";
import { createUser, signToken, createProduct, createOrder } from "./helpers.js";

const CARTS = "/api/admin/abandoned-carts";
const CUSTOMERS = "/api/admin/customers";
const HOURS = 60 * 60 * 1000;

let adminToken;
let staffToken;

beforeEach(async () => {
  adminToken = signToken(await createUser({ role: "admin", name: "Owner Admin" }));
  const role = await Role.create({ name: "Outreach Staff", permissions: ["reports", "customers", "orders"], writeAccess: [] });
  staffToken = signToken(await createUser({ role: "admin", adminRole: role._id, name: "Shop Staff" }));
});

const get = (path, token = adminToken) => request(app).get(path).set("Authorization", `Bearer ${token}`);

const staleCart = async (owner, itemName = "Blanket One") => {
  const product = await createProduct({ name: itemName, price: 800 });
  const cart = await CartSnapshot.create({
    ...(owner.user ? { user: owner.user._id } : { visitorId: owner.visitorId }),
    items: [{ product: product._id, name: product.name, image: product.image, price: product.price, quantity: 2 }],
  });
  await CartSnapshot.collection.updateOne({ _id: cart._id }, { $set: { updatedAt: new Date(Date.now() - 5 * HOURS) } });
  return cart;
};

const cartOf = (res, name) => res.body.carts.find((c) => c.name === name);
const customerOf = (res, id) => res.body.customers.find((c) => String(c._id) === String(id));

describe("abandoned carts: the WhatsApp field", () => {
  it("O-S1. a logged-in customer with a usable mobile gets the normalised number and language", async () => {
    const user = await createUser({ name: "Hindi Buyer", mobile: "98765 43210", preferredLanguage: "hi" });
    await staleCart({ user });
    const res = await get(CARTS);
    expect(res.status).toBe(200);
    expect(cartOf(res, "Hindi Buyer").whatsapp).toEqual({ phone: "919876543210", language: "hi" });
  });

  it("O-S2. an English customer gets language en", async () => {
    const user = await createUser({ name: "English Buyer", mobile: "9876543211", preferredLanguage: "en" });
    await staleCart({ user });
    expect(cartOf(await get(CARTS), "English Buyer").whatsapp).toEqual({ phone: "919876543211", language: "en" });
  });

  it("O-S3. a guest cart gets whatsapp null (there is no number to use)", async () => {
    await staleCart({ visitorId: "guest-outreach-1" });
    const cart = cartOf(await get(CARTS), "Guest (not logged in)");
    expect(cart).toBeTruthy();
    expect(cart.whatsapp).toBeNull();
  });

  it("O-S4. a customer with no usable mobile gets whatsapp null, never a wrong number", async () => {
    const user = await createUser({ name: "Bad Number", mobile: "12345" });
    await staleCart({ user });
    expect(cartOf(await get(CARTS), "Bad Number").whatsapp).toBeNull();
  });

  it("O-S5. the cart says whether the customer turned off reminders (the screen then keeps the button off)", async () => {
    const out = await createUser({ name: "Opted Out", mobile: "9876543212", reminderEmailsOptOut: true });
    const inn = await createUser({ name: "Opted In", mobile: "9876543213" });
    await staleCart({ user: out });
    await staleCart({ user: inn });
    const res = await get(CARTS);
    expect(cartOf(res, "Opted Out").reminderEmailsOptOut).toBe(true);
    expect(cartOf(res, "Opted In").reminderEmailsOptOut).toBe(false);
  });

  it("O-S6. the whatsapp object holds only phone and language", async () => {
    const user = await createUser({ name: "Keys Check", mobile: "9876543214" });
    await staleCart({ user });
    expect(Object.keys(cartOf(await get(CARTS), "Keys Check").whatsapp).sort()).toEqual(["language", "phone"]);
  });

  it("O-S7. the existing cart fields are unchanged (items, value, reminderSent, abandonedSince)", async () => {
    const user = await createUser({ name: "Old Fields", mobile: "9876543215" });
    await staleCart({ user }, "Old Fields Item");
    const cart = cartOf(await get(CARTS), "Old Fields");
    expect(cart.items).toEqual([{ name: "Old Fields Item", quantity: 2, price: 800 }]);
    expect(cart.value).toBe(1600);
    expect(cart.reminderSent).toBe(false);
    expect(cart.abandonedSince).toBeTruthy();
  });

  it("O-S8. the answer never carries a password, a token or the opt-out token", async () => {
    const user = await createUser({ name: "Clean Fields", mobile: "9876543216" });
    await staleCart({ user });
    const text = JSON.stringify((await get(CARTS)).body).toLowerCase();
    for (const secret of ["password", "optouttoken", "reminderopttoken", "jwt", "secret"]) expect(text).not.toContain(secret);
  });
});

describe("abandoned carts: only the Full Admin gets the number", () => {
  it("O-S9. restricted staff with the reports permission get the list but no whatsapp field", async () => {
    const user = await createUser({ name: "Staff View", mobile: "9876543217" });
    await staleCart({ user });
    const res = await get(CARTS, staffToken);
    expect(res.status).toBe(200);
    const cart = cartOf(res, "Staff View");
    expect(cart).toBeTruthy();
    expect(cart.whatsapp ?? null).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain("919876543217");
  });

  it("O-S10. no login and a customer are still refused", async () => {
    expect((await request(app).get(CARTS)).status).toBe(401);
    expect((await get(CARTS, signToken(await createUser()))).status).toBe(403);
  });

  it("O-S11. the route is still read-only: no write verb is accepted on the list", async () => {
    for (const method of ["post", "put", "patch"]) {
      const res = await request(app)[method](CARTS).set("Authorization", `Bearer ${adminToken}`).send({ whatsapp: { phone: "910000000000" } });
      expect([404, 405]).toContain(res.status);
    }
  });
});

describe("customers: activeOrders, cancelledOrders and the WhatsApp field", () => {
  it("O-S12. a customer with one delivered and one cancelled order: active 1, cancelled 1, totalOrders still 2", async () => {
    const user = await createUser({ name: "Mixed Orders" });
    const [p1, p2] = [await createProduct({ price: 500 }), await createProduct({ price: 700 })];
    await createOrder({ user, products: [p1], overrides: { orderStatus: "Delivered" } });
    await createOrder({ user, products: [p2], overrides: { orderStatus: "Cancelled" } });
    const row = customerOf(await get(CUSTOMERS), user._id);
    expect(row.activeOrders).toBe(1);
    expect(row.cancelledOrders).toBe(1);
    expect(row.totalOrders).toBe(2);
  });

  it("O-S13. a customer whose ONLY orders are cancelled has activeOrders 0 and cancelledOrders > 0", async () => {
    const user = await createUser({ name: "Only Cancelled" });
    await createOrder({ user, products: [await createProduct({ price: 500 })], overrides: { orderStatus: "Cancelled" } });
    await createOrder({ user, products: [await createProduct({ price: 600 })], overrides: { orderStatus: "Cancelled" } });
    const row = customerOf(await get(CUSTOMERS), user._id);
    expect(row.activeOrders).toBe(0);
    expect(row.cancelledOrders).toBe(2);
    expect(row.totalOrders).toBe(2);
  });

  it("O-S14. a customer with no order has 0 and 0", async () => {
    const user = await createUser({ name: "Never Ordered" });
    const row = customerOf(await get(CUSTOMERS), user._id);
    expect(row.activeOrders).toBe(0);
    expect(row.cancelledOrders).toBe(0);
    expect(row.totalOrders).toBe(0);
  });

  it("O-S15. Pending, Processing, Shipped and Delivered all count as active", async () => {
    const user = await createUser({ name: "All Active" });
    for (const orderStatus of ["Pending", "Processing", "Shipped", "Delivered"]) {
      await createOrder({ user, products: [await createProduct({ price: 100 })], overrides: { orderStatus } });
    }
    const row = customerOf(await get(CUSTOMERS), user._id);
    expect(row.activeOrders).toBe(4);
    expect(row.cancelledOrders).toBe(0);
  });

  it("O-S16. totalOrders and totalSpent keep counting every order, as before", async () => {
    const user = await createUser({ name: "Totals Kept" });
    await createOrder({ user, products: [await createProduct({ price: 500 })], overrides: { orderStatus: "Delivered" } });
    await createOrder({ user, products: [await createProduct({ price: 300 })], overrides: { orderStatus: "Cancelled" } });
    const row = customerOf(await get(CUSTOMERS), user._id);
    expect(row.totalOrders).toBe(2);
    expect(row.totalSpent).toBe(800);
  });

  it("O-S17. each customer gets the normalised number and the language, or null", async () => {
    const good = await createUser({ name: "Good Mobile", mobile: "+91 98765 43218", preferredLanguage: "hi" });
    const bad = await createUser({ name: "Bad Mobile", mobile: "12345" });
    const none = await createUser({ name: "No Mobile" });
    await none.collection.updateOne({ _id: none._id }, { $unset: { mobile: "" } });
    const res = await get(CUSTOMERS);
    expect(customerOf(res, good._id).whatsapp).toEqual({ phone: "919876543218", language: "hi" });
    expect(customerOf(res, bad._id).whatsapp).toBeNull();
    expect(customerOf(res, none._id).whatsapp).toBeNull();
  });

  it("O-S18. the opt-out flag is on each customer, so the screen can keep the button off", async () => {
    const out = await createUser({ name: "Out Customer", mobile: "9876543219", reminderEmailsOptOut: true });
    const row = customerOf(await get(CUSTOMERS), out._id);
    expect(row.reminderEmailsOptOut).toBe(true);
  });

  it("O-S19. only customers are listed (no admin), as before", async () => {
    const res = await get(CUSTOMERS);
    expect(res.body.customers.every((c) => c.role === "user")).toBe(true);
  });

  it("O-S20. the whatsapp object holds only phone and language", async () => {
    const user = await createUser({ name: "Keys Customer", mobile: "9876543220" });
    expect(Object.keys(customerOf(await get(CUSTOMERS), user._id).whatsapp).sort()).toEqual(["language", "phone"]);
  });
});

describe("customers: only the Full Admin gets the number", () => {
  it("O-S21. restricted staff with the customers permission get the list but no whatsapp field", async () => {
    const user = await createUser({ name: "Staff Sees", mobile: "9876543221" });
    const res = await get(CUSTOMERS, staffToken);
    expect(res.status).toBe(200);
    const row = customerOf(res, user._id);
    expect(row).toBeTruthy();
    expect(row.whatsapp ?? null).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain("919876543221");
  });

  it("O-S22. no login and a customer are still refused", async () => {
    expect((await request(app).get(CUSTOMERS)).status).toBe(401);
    expect((await get(CUSTOMERS, signToken(await createUser()))).status).toBe(403);
  });
});

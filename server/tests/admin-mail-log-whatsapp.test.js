import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// WhatsApp click-to-chat, backend (owner-approved design 2026-12-07).
// The admin clicks a button next to an email row and WhatsApp opens with a
// ready message; NOTHING is sent by the server (no API, no automation).
// So the server's only job is to hand the Full Admin the customer's
// WhatsApp-ready number and language on each email-log row:
//   row.whatsapp = { phone: "91XXXXXXXXXX", language: "en" | "hi" } | null
//   - the number is the customer's mobile normalised to 91 + 10 digits
//     (an Indian mobile starts with 6-9); anything else gives null
//   - null for the owner's own copies (audience "admin") and for rows with
//     no customer, and for customers with no usable mobile
//   - a skipped NO_EMAIL row keeps its number: that is the very case where
//     WhatsApp is the only way to reach the customer
//   - language is the customer's preferredLanguage
//   - Full Admin only (the existing guard); never in the CSV export, never
//     in customer-search, never anywhere else

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import MailLog from "../models/MailLog.js";
import Role from "../models/Role.js";
import { createUser, signToken } from "./helpers.js";

const LIST = "/api/admin/mail-logs";
const EXPORT = "/api/admin/mail-logs/export";
const SEARCH = "/api/admin/customer-search";

let adminToken;
let seq = 0;

beforeEach(async () => {
  adminToken = signToken(await createUser({ role: "admin", name: "Owner Admin" }));
});

const get = (path, token = adminToken) => {
  const req = request(app).get(path);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};

const mk = async (over = {}) => {
  seq += 1;
  return MailLog.create({
    sendId: `wa-test-${seq}-${new mongoose.Types.ObjectId()}`,
    messageId: `<wa-${seq}@test>`,
    recipient: `wa-${seq}@example.com`,
    role: "to",
    audience: "customer",
    type: "order_status",
    subject: `Subject ${seq}`,
    status: "accepted",
    ...over,
  });
};

describe("WhatsApp field on email-log rows", () => {
  it("W3. a customer's row carries the normalised number and the customer's language", async () => {
    const customer = await createUser({ mobile: "98765 43210", preferredLanguage: "hi" });
    await mk({ user: customer._id, recipient: customer.email });
    const res = await get(LIST);
    expect(res.status).toBe(200);
    expect(res.body.items[0].whatsapp).toEqual({ phone: "919876543210", language: "hi" });
  });

  it("W4. an English customer gets language en", async () => {
    const customer = await createUser({ mobile: "9876543211", preferredLanguage: "en" });
    await mk({ user: customer._id });
    expect((await get(LIST)).body.items[0].whatsapp).toEqual({ phone: "919876543211", language: "en" });
  });

  it("W5. a customer with no usable mobile gets whatsapp null (never a wrong number)", async () => {
    const customer = await createUser({ mobile: "12345" });
    await mk({ user: customer._id });
    expect((await get(LIST)).body.items[0].whatsapp).toBeNull();
  });

  it("W6. a customer with no mobile at all gets whatsapp null", async () => {
    const customer = await createUser();
    await customer.collection.updateOne({ _id: customer._id }, { $unset: { mobile: "" } });
    await mk({ user: customer._id });
    expect((await get(LIST)).body.items[0].whatsapp).toBeNull();
  });

  it("W7. the owner's own copy (audience admin) never carries a number, even if linked to a customer", async () => {
    const customer = await createUser({ mobile: "9876543212" });
    await mk({ user: customer._id, audience: "admin", type: "admin_review_copy" });
    const res = await get(`${LIST}?audience=admin`);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].whatsapp).toBeNull();
  });

  it("W8. a row with no customer (a guest address) gets whatsapp null", async () => {
    await mk({ user: undefined, recipient: "guest@example.com" });
    expect((await get(LIST)).body.items[0].whatsapp).toBeNull();
  });

  it("W9. a skipped NO_EMAIL row keeps the number: WhatsApp is then the only way to reach them", async () => {
    const customer = await createUser({ mobile: "9876543213", preferredLanguage: "hi" });
    await mk({ user: customer._id, status: "skipped", reasonCode: "NO_EMAIL", messageId: null, recipient: null, type: "loyalty_expiry" });
    const [row] = (await get(LIST)).body.items;
    expect(row.reasonCode).toBe("NO_EMAIL");
    expect(row.whatsapp).toEqual({ phone: "919876543213", language: "hi" });
  });

  it("W10. an OPTED_OUT row also reports the number (the screen, not the server, decides to disable the button)", async () => {
    const customer = await createUser({ mobile: "9876543214" });
    await mk({ user: customer._id, status: "skipped", reasonCode: "OPTED_OUT", messageId: null, type: "review_request", notice: "request" });
    expect((await get(LIST)).body.items[0].whatsapp).toEqual({ phone: "919876543214", language: "en" });
  });

  it("W11. the row exposes only phone and language inside whatsapp, and the raw mobile is not a row field", async () => {
    const customer = await createUser({ mobile: "9876543215" });
    await mk({ user: customer._id });
    const [row] = (await get(LIST)).body.items;
    expect(Object.keys(row.whatsapp).sort()).toEqual(["language", "phone"]);
    expect(row).not.toHaveProperty("mobile");
    expect(row.customer).toEqual({ id: String(customer._id), name: customer.name, email: customer.email });
    expect(JSON.stringify(row)).not.toMatch(/password|token|otp-code/i);
  });

  it("W12. the filtered list used by a customer's own page carries it too (?customerId=)", async () => {
    const customer = await createUser({ mobile: "9876543216" });
    await mk({ user: customer._id });
    const res = await get(`${LIST}?customerId=${customer._id}`);
    expect(res.body.items[0].whatsapp).toEqual({ phone: "919876543216", language: "en" });
  });
});

describe("WhatsApp numbers stay Full-Admin-only and out of other outputs", () => {
  it("W13. no login and a customer are refused (so no number leaks)", async () => {
    const customer = await createUser({ mobile: "9876543217" });
    await mk({ user: customer._id });
    expect((await get(LIST, null)).status).toBe(401);
    const res = await get(LIST, signToken(customer));
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain("9876543217");
  });

  it("W14. restricted staff are refused even with every permission", async () => {
    const customer = await createUser({ mobile: "9876543218" });
    await mk({ user: customer._id });
    const role = await Role.create({ name: "Mail Role", permissions: ["dashboard", "customers", "orders", "reports", "settings"], writeAccess: [] });
    const staff = await createUser({ role: "admin", adminRole: role._id, name: "Shop Staff" });
    const res = await get(LIST, signToken(staff));
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain("9876543218");
  });

  it("W15. the CSV export does not contain the number", async () => {
    const customer = await createUser({ mobile: "9876543219" });
    await mk({ user: customer._id });
    const res = await get(EXPORT);
    expect(res.status).toBe(200);
    expect(res.text).not.toContain("9876543219");
    expect(res.text).not.toContain("919876543219");
  });

  it("W16. customer-search (the picker) does not return the number", async () => {
    const customer = await createUser({ name: "Whatsapp Person", mobile: "9876543220" });
    const res = await get(`${SEARCH}?q=Whatsapp`);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([{ id: String(customer._id), name: "Whatsapp Person", email: customer.email }]);
    expect(JSON.stringify(res.body)).not.toContain("9876543220");
  });

  it("W17. the new field is read-only: there is still no write route for mail logs", async () => {
    const customer = await createUser({ mobile: "9876543221" });
    const log = await mk({ user: customer._id });
    for (const method of ["post", "put", "patch", "delete"]) {
      const res = await request(app)[method](`${LIST}/${log._id}`).set("Authorization", `Bearer ${adminToken}`).send({ whatsapp: { phone: "910000000000" } });
      expect([404, 405]).toContain(res.status);
    }
  });
});

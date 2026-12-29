// Integration tests for POST /api/contact hardening (real app, in-memory MongoDB).
// Rate limits are switched off here (DISABLE_AUTH_RATE_LIMIT) so many requests can be sent; the limits
// themselves are tested in contact-ratelimit.test.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
});
// No real email is ever sent from a test.
vi.mock("../config/mailer.js", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  parseEmailList: (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean),
}));

import "./setup.js";
import app from "../app.js";
import { sendEmail } from "../config/mailer.js";
import ContactMessage from "../models/ContactMessage.js";
import { createUser, signToken } from "./helpers.js";
import { buildEnquiryPayload as buildItPayload } from "../../client/src/config/itServices.js";
import { buildAcEnquiryPayload } from "../../client/src/config/accountingServices.js";

const post = (body) => request(app).post("/api/contact").send(body);
const good = (over = {}) => ({ name: "Ravi Sharma", email: "Ravi@Example.com", mobile: "9876543210", subject: "General Inquiry", message: "Do you deliver to Indirapuram?", ...over });

const ID = "5b9f2c1e-8a47-4c3d-9e10-0a1b2c3d4e5f";
const itFull = (over = {}, id = null) => buildItPayload({ name: "Anil Verma", businessName: "Verma Stores", mobile: "+971 (0) 50 - 123 4567 8", country: "Other", otherCountry: "UAE", email: "anil@example.com", service: "SEO", budget: "", details: "Please help.", ...over }, id);
const acFull = (over = {}, id = null) => buildAcEnquiryPayload({ name: "Meena Gupta", businessName: "Gupta Traders", mobile: "9811223344", email: "meena@example.com", businessType: "Retail shop", service: "Tally Prime entry / maintenance", details: "Please help.", ...over }, id);
const types = () => sendEmail.mock.calls.map(([m]) => m.meta.type).sort();
const settle = () => new Promise((r) => setTimeout(r, 100));

beforeEach(() => {
  sendEmail.mockReset();
  sendEmail.mockResolvedValue(undefined);
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("existing forms still work end to end", () => {
  it("shop Contact page", async () => {
    const res = await post(good());
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, message: "Message sent successfully" });
    const doc = await ContactMessage.findOne().lean();
    expect(doc).toMatchObject({ name: "Ravi Sharma", email: "ravi@example.com", mobile: "9876543210", subject: "General Inquiry", isRead: false });
  });

  it("IT Services form (real client payload builder)", async () => {
    const payload = buildItPayload({ name: "Anil Verma", businessName: "Verma Stores", mobile: "9998887776", email: "anil@example.com", service: "Business Website Development", budget: "Under ₹15,000", details: "Need a simple website." });
    const res = await post(payload);
    expect(res.status).toBe(201);
    const doc = await ContactMessage.findOne().lean();
    expect(doc.subject).toBe("IT Services Enquiry");
    expect(doc.message).toContain("Verma Stores");
  });

  it("Accounting Services form (real client payload builder), Hindi text at maximum length", async () => {
    const payload = buildAcEnquiryPayload({
      name: "मीना गुप्ता", email: "meena@example.com", mobile: "9811223344", businessName: "Gupta Traders",
      businessType: "Retail shop", service: "Tally Prime entry / maintenance", details: "क".repeat(2000),
    });
    expect(payload.subject).toBe("Accounting Services Enquiry");
    const res = await post(payload);
    expect(res.status).toBe(201);
    const doc = await ContactMessage.findOne().lean();
    expect(doc.name).toBe("मीना गुप्ता");
    expect(doc.subject).toBe("Accounting Services Enquiry");
    expect(doc.message).toContain("Business: Gupta Traders");
  });

  it("a shop form with the optional mobile empty", async () => {
    expect((await post(good({ mobile: "" }))).status).toBe(201);
  });
});

describe("invalid input is a clean 400 and stores nothing (it used to be a 500 or silently odd)", () => {
  const bad = [
    ["object name", good({ name: { $ne: "" } })],
    ["array subject", good({ subject: ["a", "b"] })],
    ["number message", good({ message: 12345 })],
    ["object mobile", good({ mobile: { $gt: "" } })],
    ["whitespace-only name", good({ name: "    " })],
    ["name too long", good({ name: "a".repeat(101) })],
    ["subject too long", good({ subject: "s".repeat(151) })],
    ["message too long", good({ message: "m".repeat(5001) })],
    ["mobile too long", good({ mobile: "9".repeat(41) })],
    ["object email", good({ email: { $ne: "" } })],
    ["object message", good({ message: { $ne: "" } })],
    ["email too long", good({ email: `${"a".repeat(250)}@example.com` })],
    ["IT enquiry with an object name", { ...itFull({}, ID), name: { $ne: "" } }],
    ["Accounting enquiry with an over-long message", { ...acFull({}, ID), message: "m".repeat(5001) }],
    ["bad email", good({ email: "nope" })],
    ["missing fields", { name: "A" }],
    ["array body", [good()]],
  ];
  for (const [label, body] of bad) {
    it(label, async () => {
      const res = await post(body);
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(res.body.success).toBe(false);
      expect(await ContactMessage.countDocuments()).toBe(0);
      await settle();
      expect(sendEmail).not.toHaveBeenCalled();
    });
  }
  it("no body at all is a 400", async () => {
    expect((await request(app).post("/api/contact")).status).toBe(400);
  });
  it("exactly-at-the-limit values are accepted", async () => {
    const res = await post(good({ name: "a".repeat(100), subject: "s".repeat(150), message: "m".repeat(5000), mobile: "9".repeat(40) }));
    expect(res.status).toBe(201);
  });
  it("a request body that is not valid JSON gets a 400, not a 500", async () => {
    const res = await request(app).post("/api/contact").set("Content-Type", "application/json").send("{ not json");
    expect(res.status).toBe(400);
  });
});

describe("honeypot", () => {
  it("a filled 'website' field returns the same success response but stores nothing", async () => {
    const res = await post(good({ website: "http://spam.example" }));
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, message: "Message sent successfully" });
    expect(await ContactMessage.countDocuments()).toBe(0);
  });
  for (const [label, body] of [["IT Services", () => itFull({}, ID)], ["Accounting Services", () => acFull({}, ID)]]) {
    it(`${label}: a direct API call with 'website' filled saves nothing, emails no one and does not use up the requestId`, async () => {
      const res = await post({ ...body(), website: "x" });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ success: true, message: "Message sent successfully" });
      await settle();
      expect(sendEmail).not.toHaveBeenCalled();
      expect(await ContactMessage.countDocuments()).toBe(0);
      await post(body());
      expect(await ContactMessage.countDocuments()).toBe(1);
    });
  }
  it("an empty 'website' field is a normal request", async () => {
    expect((await post(good({ website: "" }))).status).toBe(201);
    expect(await ContactMessage.countDocuments()).toBe(1);
  });
});

describe("emails and duplicate protection are unchanged", () => {
  for (const [label, make, expected] of [
    ["IT Services", itFull, ["admin_it_enquiry", "it_enquiry_confirmation"]],
    ["Accounting Services", acFull, ["ac_enquiry_confirmation", "admin_ac_enquiry"]],
  ]) {
    it(`${label}: one alert and one confirmation; a retry and simultaneous submits with the same requestId add nothing`, async () => {
      await ContactMessage.init(); // the unique index must exist before the race
      const email = `race-${label.slice(0, 2).toLowerCase()}@example.com`;
      const all = await Promise.all([1, 2, 3].map(() => post(make({ email }, ID))));
      expect(all.map((r) => r.status)).toEqual([201, 201, 201]);
      expect((await post(make({ email }, ID.toUpperCase()))).status).toBe(201);
      await vi.waitFor(() => expect(types()).toEqual(expected));
      await settle();
      expect(types()).toEqual(expected);
      expect(await ContactMessage.countDocuments()).toBe(1);
    });
  }
  it("a shop message sends no email, as before", async () => {
    await post(good());
    await settle();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("admin routes", () => {
  it("list, mark as read and delete still work for an admin, and stay closed to the public", async () => {
    await post(good());
    const { _id } = await ContactMessage.findOne().lean();
    expect((await request(app).get("/api/contact/admin")).status).toBe(401);
    const token = signToken(await createUser({ role: "admin" }));
    const as = (r) => r.set("Authorization", `Bearer ${token}`);
    const list = await as(request(app).get("/api/contact/admin"));
    expect(list.status).toBe(200);
    expect(list.body.messages).toHaveLength(1);
    expect((await as(request(app).put(`/api/contact/${_id}/read`))).status).toBe(200);
    expect((await ContactMessage.findById(_id).lean()).isRead).toBe(true);
    expect((await as(request(app).delete(`/api/contact/${_id}`))).status).toBe(200);
    expect(await ContactMessage.countDocuments()).toBe(0);
  });
});

describe("mass assignment", () => {
  it("client-supplied internal fields are ignored", async () => {
    const res = await post(good({ isRead: true, createdAt: "2001-01-01", _id: "507f1f77bcf86cd799439011", __v: 9 }));
    expect(res.status).toBe(201);
    const doc = await ContactMessage.findOne().lean();
    expect(doc.isRead).toBe(false);
    expect(String(doc._id)).not.toBe("507f1f77bcf86cd799439011");
    expect(new Date(doc.createdAt).getFullYear()).toBeGreaterThan(2020);
  });
});

describe("error logging does not leak what the visitor typed", () => {
  it("a database failure is a generic 500 and the log line carries only the error type and code", async () => {
    const err = Object.assign(new Error("E11000 duplicate key { name: 'Ravi Sharma', mobile: '9876543210', message: 'PAN ABCDE1234F' }"), { name: "MongoServerError", code: 11000 });
    vi.spyOn(ContactMessage, "create").mockRejectedValue(err);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post(good({ name: "Ravi Sharma", mobile: "9876543210", message: "PAN ABCDE1234F" }));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, message: "Unable to send message. Please try again." });
    const logged = JSON.stringify(spy.mock.calls.map((c) => c.map((x) => (x instanceof Error ? { name: x.name, message: x.message, stack: x.stack } : x))));
    for (const secret of ["Ravi", "9876543210", "ABCDE1234F", "ravi@example.com"]) expect(logged, secret).not.toContain(secret);
    expect(logged).toContain("MongoServerError");
    expect(logged).toContain("11000");
  });
});

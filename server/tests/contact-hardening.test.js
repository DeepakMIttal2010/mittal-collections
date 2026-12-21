// Integration tests for POST /api/contact hardening (real app, in-memory MongoDB).
// Rate limits are switched off here (DISABLE_AUTH_RATE_LIMIT) so many requests can be sent; the limits
// themselves are tested in contact-ratelimit.test.js.
import { describe, it, expect, vi, afterEach } from "vitest";
import request from "supertest";

process.env.DISABLE_AUTH_RATE_LIMIT = "true";

import "./setup.js";
const { default: app } = await import("../app.js");
const { default: ContactMessage } = await import("../models/ContactMessage.js");
import { buildEnquiryPayload as buildItPayload } from "../../client/src/config/itServices.js";
import { buildAcEnquiryPayload } from "../../client/src/config/accountingServices.js";

const post = (body) => request(app).post("/api/contact").send(body);
const good = (over = {}) => ({ name: "Ravi Sharma", email: "Ravi@Example.com", mobile: "9876543210", subject: "General Inquiry", message: "Do you deliver to Indirapuram?", ...over });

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
    ["mobile too long", good({ mobile: "9".repeat(21) })],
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
    });
  }
  it("exactly-at-the-limit values are accepted", async () => {
    const res = await post(good({ name: "a".repeat(100), subject: "s".repeat(150), message: "m".repeat(5000), mobile: "9".repeat(20) }));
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
  it("an empty 'website' field is a normal request", async () => {
    expect((await post(good({ website: "" }))).status).toBe(201);
    expect(await ContactMessage.countDocuments()).toBe(1);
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

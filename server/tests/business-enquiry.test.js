import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// The rate-limit escape hatch is read at module load; set before app.js.
// (The limiter itself is covered in business-enquiry-ratelimit.test.js.)
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
  process.env.ADMIN_NOTIFICATION_EMAIL = "owner@example.com";
  process.env.BUSINESS_ENQUIRY_HASH_SECRET = "test-bq-hash-secret";
});

vi.mock("../config/mailer.js", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  parseEmailList: (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean),
}));

import "./setup.js";
import app from "../app.js";
import { sendEmail } from "../config/mailer.js";
import BusinessEnquiry from "../models/BusinessEnquiry.js";
import { __resetIndexReadyForTests } from "../controllers/businessEnquiryController.js";
import { PERMISSION_KEYS } from "../config/adminPermissions.js";
import Role from "../models/Role.js";
import { createUser, signToken } from "./helpers.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";

let seq = 0;
const payload = (over = {}) => {
  seq += 1;
  return {
    requestId: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    startedAt: Date.now() - 20000,
    website: "",
    name: "Ravi Kumar",
    mobile: "9876543210",
    businessName: "Kumar Textiles",
    email: "ravi@example.com",
    city: "Meerut",
    state: "Uttar Pradesh",
    businessCategory: "Home Furnishing & Decor",
    enquiryType: "WEBSITE",
    description: "We sell bedsheets in the local market.",
    consent: true,
    ...over,
  };
};

const post = (body) => request(app).post("/api/business-enquiries").set("User-Agent", UA).send(body);
const asAdmin = async () => signToken(await createUser({ role: "admin", name: "Owner Admin" }));
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const waitMail = () => vi.waitFor(() => expect(sendEmail).toHaveBeenCalled());

beforeEach(() => {
  sendEmail.mockClear();
  sendEmail.mockResolvedValue(undefined);
  __resetIndexReadyForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/business-enquiries — validation", () => {
  it("saves a valid website enquiry and returns only success + referenceNo", async () => {
    const res = await post(payload());
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.referenceNo).toMatch(/^MCBP-\d{4}-[A-Z0-9]{4,}$/);
    expect(Object.keys(res.body).sort()).toEqual(["referenceNo", "success"].sort());
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("9876543210");
    expect(text).not.toContain("ravi@example.com");
    expect(await BusinessEnquiry.countDocuments()).toBe(1);
  });

  it("accepts a seller enquiry with its own optional details and drops the other type's fields", async () => {
    const res = await post(
      payload({
        enquiryType: "SELLER",
        email: "",
        details: { productCategory: "Towels", approxProducts: "50", businessType: "Manufacturer", hasWebsite: "yes" },
      }),
    );
    expect(res.status).toBe(201);
    const doc = await BusinessEnquiry.findOne().lean();
    expect(doc.details.businessType).toBe("Manufacturer");
    expect(doc.details.hasWebsite).toBeUndefined();
  });

  it("normalises +91 / spaces in the mobile number", async () => {
    const res = await post(payload({ mobile: "+91 98765 43210" }));
    expect(res.status).toBe(201);
    expect((await BusinessEnquiry.findOne().lean()).mobile).toBe("9876543210");
  });

  it.each([
    ["short mobile", { mobile: "12345" }],
    ["mobile not starting 6-9", { mobile: "5876543210" }],
    ["bad email", { email: "not-an-email" }],
    ["missing name", { name: "" }],
    ["missing business name", { businessName: "" }],
    ["missing city", { city: "" }],
    ["missing state", { state: "" }],
    ["missing description", { description: "" }],
    ["category outside whitelist", { businessCategory: "Weapons" }],
    ["bad enquiry type", { enquiryType: "HACK" }],
    ["over-long description", { description: "x".repeat(1001) }],
    ["over-long name", { name: "x".repeat(101) }],
    ["no consent", { consent: false }],
    ["consent missing", { consent: undefined }],
    ["bad requestId", { requestId: "not-a-uuid" }],
    ["object mobile (NoSQL operator)", { mobile: { $gt: "" } }],
    ["object name (NoSQL operator)", { name: { $ne: 1 } }],
    ["bad seller business type", { enquiryType: "SELLER", details: { businessType: "Alien" } }],
  ])("rejects %s with 400 and stores nothing", async (_label, over) => {
    const res = await post(payload(over));
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(await BusinessEnquiry.countDocuments()).toBe(0);
  });

  it("ignores client-supplied status, history, notes and ids", async () => {
    const res = await post(
      payload({
        status: "Converted",
        statusHistory: [{ from: "x", to: "Converted" }],
        internalNotes: [{ text: "hacked" }],
        ipHash: "forged",
        referenceNo: "FORGED-1",
        possibleDuplicateOf: "000000000000000000000000",
      }),
    );
    expect(res.status).toBe(201);
    const doc = await BusinessEnquiry.findOne().select("+ipHash").lean();
    expect(doc.status).toBe("New");
    expect(doc.internalNotes).toHaveLength(0);
    expect(doc.referenceNo).not.toBe("FORGED-1");
    expect(doc.ipHash).not.toBe("forged");
  });

  it("records consent time and notice version", async () => {
    await post(payload());
    const doc = await BusinessEnquiry.findOne().lean();
    expect(doc.consent.accepted).toBe(true);
    expect(doc.consent.noticeVersion).toMatch(/^\d{4}-\d{2}-v\d+$/);
    expect(new Date(doc.consent.at).getTime()).toBeGreaterThan(Date.now() - 60000);
  });
});

describe("POST /api/business-enquiries — spam and duplicates", () => {
  it("silently drops honeypot submissions (fake success, nothing stored, no mail)", async () => {
    const res = await post(payload({ website: "http://spam.example" }));
    expect(res.status).toBe(201);
    expect(await BusinessEnquiry.countDocuments()).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("rejects a form submitted faster than a human can fill it", async () => {
    const res = await post(payload({ startedAt: Date.now() - 500 }));
    expect(res.status).toBe(400);
    expect(await BusinessEnquiry.countDocuments()).toBe(0);
  });

  it("rejects a missing or absurd startedAt", async () => {
    expect((await post(payload({ startedAt: undefined }))).status).toBe(400);
    expect((await post(payload({ startedAt: Date.now() + 99999999 }))).status).toBe(400);
  });

  it("is idempotent on requestId: a retry returns the same reference, one record, one mail", async () => {
    const body = payload();
    const a = await post(body);
    const b = await post(body);
    expect([200, 201]).toContain(b.status);
    expect(b.body.referenceNo).toBe(a.body.referenceNo);
    expect(await BusinessEnquiry.countDocuments()).toBe(1);
    await waitMail();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("creates exactly one record for 10 parallel submissions of the same requestId", async () => {
    const body = payload();
    const results = await Promise.all(Array.from({ length: 10 }, () => post(body)));
    results.forEach((r) => expect([200, 201]).toContain(r.status));
    expect(new Set(results.map((r) => r.body.referenceNo)).size).toBe(1);
    expect(await BusinessEnquiry.countDocuments()).toBe(1);
  });

  it("does NOT block a second, different enquiry from the same mobile; flags it for admin only", async () => {
    const first = await post(payload());
    const second = await post(payload({ description: "A different second enquiry." }));
    expect(second.status).toBe(201);
    expect(second.body.referenceNo).not.toBe(first.body.referenceNo);
    expect(JSON.stringify(second.body)).not.toContain(first.body.referenceNo);
    expect(await BusinessEnquiry.countDocuments()).toBe(2);
    const docs = await BusinessEnquiry.find().sort({ createdAt: 1 }).lean();
    expect(String(docs[1].possibleDuplicateOf)).toBe(String(docs[0]._id));
    expect(docs[0].possibleDuplicateOf).toBeFalsy();
  });
});

describe("POST /api/business-enquiries — indexes (T1)", () => {
  it("has unique indexes on referenceNo and requestId, and no TTL index", async () => {
    await BusinessEnquiry.init();
    const idx = await BusinessEnquiry.collection.indexes();
    const uniqueOn = (field) => idx.some((i) => i.unique && i.key[field] === 1);
    expect(uniqueOn("referenceNo")).toBe(true);
    expect(uniqueOn("requestId")).toBe(true);
    expect(idx.some((i) => i.expireAfterSeconds !== undefined)).toBe(false);
  });

  it("returns 503 and stores nothing when the indexes cannot be confirmed", async () => {
    vi.spyOn(BusinessEnquiry, "init").mockRejectedValue(new Error("index build failed"));
    const res = await post(payload());
    expect(res.status).toBe(503);
    expect(await BusinessEnquiry.countDocuments()).toBe(0);
  });
});

describe("POST /api/business-enquiries — status history, IP hash (T3, R4)", () => {
  it("writes the initial null -> New history entry with the record itself", async () => {
    await post(payload());
    const doc = await BusinessEnquiry.findOne().lean();
    expect(doc.statusHistory).toHaveLength(1);
    expect(doc.statusHistory[0]).toMatchObject({ from: null, to: "New" });
  });

  it("stores a keyed hash, never the raw IP, and hides it from queries by default", async () => {
    await post(payload());
    const plain = await BusinessEnquiry.findOne().lean();
    expect(plain.ipHash).toBeUndefined();
    const withHash = await BusinessEnquiry.findOne().select("+ipHash").lean();
    expect(withHash.ipHash).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify(withHash)).not.toMatch(/127\.0\.0\.1|::1/);
  });

  it("still saves the enquiry (empty ipHash) when no hash secret is configured", async () => {
    const saved = process.env.BUSINESS_ENQUIRY_HASH_SECRET;
    delete process.env.BUSINESS_ENQUIRY_HASH_SECRET;
    try {
      const res = await post(payload());
      expect(res.status).toBe(201);
      const doc = await BusinessEnquiry.findOne().select("+ipHash").lean();
      expect(doc.ipHash || "").toBe("");
    } finally {
      process.env.BUSINESS_ENQUIRY_HASH_SECRET = saved;
    }
  });
});

describe("POST /api/business-enquiries — owner email (R5, T4)", () => {
  it("sends one mail to the env address with a fixed subject and marks it sent", async () => {
    const res = await post(payload());
    await waitMail();
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("owner@example.com");
    expect(mail.subject).toBe(`New business enquiry — ${res.body.referenceNo}`);
    await vi.waitFor(async () => {
      const doc = await BusinessEnquiry.findOne().lean();
      expect(doc.notification.status).toBe("sent");
    });
  });

  it("escapes all user text in the mail body and keeps user text out of the subject", async () => {
    const evil = '<script>alert(1)</script>"><img src=x onerror=alert(2)>';
    await post(payload({ name: evil, businessName: evil, description: `${evil}\r\nBcc: attacker@example.com`, message: evil }));
    await waitMail();
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<img src=x");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.subject).not.toMatch(/script|attacker|\r|\n/);
  });

  it("still returns 201 and keeps the enquiry when the mail fails; marks it failed", async () => {
    sendEmail.mockRejectedValue(new Error("Brevo send failed (401)"));
    const res = await post(payload());
    expect(res.status).toBe(201);
    await vi.waitFor(async () => {
      const doc = await BusinessEnquiry.findOne().lean();
      expect(doc.notification.status).toBe("failed");
      expect(doc.notification.errorType).toBeTruthy();
    });
    expect(await BusinessEnquiry.countDocuments()).toBe(1);
  });

  it("responds quickly even if the mail provider is very slow", async () => {
    sendEmail.mockImplementation(() => new Promise(() => {}));
    const started = Date.now();
    const res = await post(payload());
    expect(res.status).toBe(201);
    expect(Date.now() - started).toBeLessThan(3000);
    const doc = await BusinessEnquiry.findOne().lean();
    expect(["pending", "sent"]).toContain(doc.notification.status);
  });

  it("never writes personal data to the logs, including on mail failure", async () => {
    sendEmail.mockRejectedValue(new Error("Brevo send failed (401): boom"));
    const spies = ["log", "info", "warn", "error"].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await post(payload({ name: "Zed Unique Name", mobile: "9123456780", email: "zed.unique@example.com" }));
    await vi.waitFor(async () => {
      expect((await BusinessEnquiry.findOne().lean()).notification.status).toBe("failed");
    });
    const logged = spies.flatMap((s) => s.mock.calls.flat().map(String)).join("\n");
    expect(logged).not.toContain("Zed Unique Name");
    expect(logged).not.toContain("9123456780");
    expect(logged).not.toContain("zed.unique@example.com");
  });
});

describe("admin authorization (R7) — every endpoint enforces it server-side", () => {
  const endpoints = (id) => [
    ["get", "/api/business-enquiries/admin"],
    ["get", `/api/business-enquiries/admin/${id}`],
    ["put", `/api/business-enquiries/admin/${id}`, { status: "Contacted" }],
    ["post", `/api/business-enquiries/admin/${id}/notes`, { text: "hello" }],
  ];

  const call = (token, [method, url, body]) => {
    const r = request(app)[method](url);
    if (token) r.set(auth(token));
    return body ? r.send(body) : r;
  };

  it("requires the permission key to exist in the server permission list", () => {
    expect(PERMISSION_KEYS).toContain("business-enquiries");
  });

  it("401 without login, 403 for a customer, 403 for a restricted admin without the permission", async () => {
    await post(payload());
    const id = String((await BusinessEnquiry.findOne().lean())._id);
    const customer = signToken(await createUser());
    const role = await Role.create({ name: "Orders only", permissions: ["orders"] });
    const staff = signToken(await createUser({ role: "admin", adminRole: role._id }));
    for (const ep of endpoints(id)) {
      expect((await call(null, ep)).status).toBe(401);
      expect((await call(customer, ep)).status).toBe(403);
      expect((await call(staff, ep)).status).toBe(403);
    }
  });

  it("200 for a restricted admin WITH the permission and for a full admin", async () => {
    await post(payload());
    const id = String((await BusinessEnquiry.findOne().lean())._id);
    const role = await Role.create({ name: "Biz", permissions: ["business-enquiries"] });
    const staff = signToken(await createUser({ role: "admin", adminRole: role._id }));
    const full = await asAdmin();
    for (const token of [staff, full]) {
      expect((await call(token, ["get", "/api/business-enquiries/admin"])).status).toBe(200);
      expect((await call(token, ["get", `/api/business-enquiries/admin/${id}`])).status).toBe(200);
    }
  });

  it("400 for a malformed id", async () => {
    const res = await request(app).get("/api/business-enquiries/admin/not-an-id").set(auth(await asAdmin()));
    expect(res.status).toBe(400);
  });

  it("exposes no public GET, PUT or DELETE", async () => {
    await post(payload());
    const id = String((await BusinessEnquiry.findOne().lean())._id);
    expect((await request(app).get("/api/business-enquiries")).status).toBe(404);
    expect((await request(app).get(`/api/business-enquiries/${id}`)).status).toBe(404);
    expect((await request(app).delete(`/api/business-enquiries/${id}`)).status).toBe(404);
  });
});

describe("admin list and detail", () => {
  const seed = async () => {
    await post(payload({ name: "Asha Verma", mobile: "9811111111", businessName: "Asha Crafts", city: "Jaipur", state: "Rajasthan", enquiryType: "SELLER", businessCategory: "Handicrafts & Gifts" }));
    await post(payload({ name: "Bilal Khan", mobile: "9822222222", businessName: "Khan Footwear", city: "Agra", state: "Uttar Pradesh", businessCategory: "Footwear" }));
    await post(payload({ name: "Chitra Rao", mobile: "9833333333", businessName: "Rao Foods", city: "Agra", state: "Uttar Pradesh", businessCategory: "Grocery" }));
  };

  it("lists newest first with no mobile, email, ipHash or requestId in rows", async () => {
    await seed();
    const res = await request(app).get("/api/business-enquiries/admin").set(auth(await asAdmin()));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/9811111111|ravi@example.com|ipHash|requestId/);
    expect(res.body.enquiries[0].name).toBe("Chitra Rao");
  });

  it("searches by name, mobile and business name, safely escaping regex characters", async () => {
    await seed();
    const t = await asAdmin();
    const q = async (s) => (await request(app).get("/api/business-enquiries/admin").query({ search: s }).set(auth(t))).body;
    expect((await q("Asha")).total).toBe(1);
    expect((await q("9822222222")).total).toBe(1);
    expect((await q("Rao Foods")).total).toBe(1);
    const weird = await request(app).get("/api/business-enquiries/admin").query({ search: "(" }).set(auth(t));
    expect(weird.status).toBe(200);
    expect(weird.body.total).toBe(0);
  });

  it("filters by type, status, city and state", async () => {
    await seed();
    const t = await asAdmin();
    const q = async (o) => (await request(app).get("/api/business-enquiries/admin").query(o).set(auth(t))).body.total;
    expect(await q({ type: "SELLER" })).toBe(1);
    expect(await q({ city: "Agra" })).toBe(2);
    expect(await q({ state: "Rajasthan" })).toBe(1);
    expect(await q({ status: "New" })).toBe(3);
    expect(await q({ status: "Closed" })).toBe(0);
  });

  it("ignores operator objects in query filters", async () => {
    await seed();
    const res = await request(app).get("/api/business-enquiries/admin?status[$ne]=New").set(auth(await asAdmin()));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
  });

  it("detail shows full contact data but never ipHash/requestId, and flags duplicates", async () => {
    await post(payload());
    await post(payload({ description: "second" }));
    const docs = await BusinessEnquiry.find().sort({ createdAt: 1 }).lean();
    const res = await request(app).get(`/api/business-enquiries/admin/${docs[1]._id}`).set(auth(await asAdmin()));
    expect(res.status).toBe(200);
    expect(res.body.enquiry.mobile).toBe("9876543210");
    expect(res.body.enquiry.possibleDuplicateOf).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/ipHash|requestId/);
  });
});

describe("admin status, history and notes (R3)", () => {
  const make = async () => {
    await post(payload());
    return String((await BusinessEnquiry.findOne().lean())._id);
  };

  it("changes status and appends history in one update, recording the admin", async () => {
    const id = await make();
    const res = await request(app).put(`/api/business-enquiries/admin/${id}`).set(auth(await asAdmin())).send({ status: "Contacted" });
    expect(res.status).toBe(200);
    const doc = await BusinessEnquiry.findById(id).lean();
    expect(doc.status).toBe("Contacted");
    expect(doc.statusHistory).toHaveLength(2);
    expect(doc.statusHistory[1]).toMatchObject({ from: "New", to: "Contacted", byName: "Owner Admin" });
    expect(doc.statusHistory[1].by).toBeTruthy();
  });

  it("rejects an unknown status and leaves the record untouched", async () => {
    const id = await make();
    const res = await request(app).put(`/api/business-enquiries/admin/${id}`).set(auth(await asAdmin())).send({ status: "Hacked" });
    expect(res.status).toBe(400);
    const doc = await BusinessEnquiry.findById(id).lean();
    expect(doc.status).toBe("New");
    expect(doc.statusHistory).toHaveLength(1);
  });

  it("cannot be used to rewrite history, notes or other fields", async () => {
    const id = await make();
    await request(app).put(`/api/business-enquiries/admin/${id}`).set(auth(await asAdmin())).send({
      status: "Contacted",
      statusHistory: [],
      internalNotes: [{ text: "forged" }],
      name: "Renamed",
      mobile: "9000000000",
    });
    const doc = await BusinessEnquiry.findById(id).lean();
    expect(doc.statusHistory).toHaveLength(2);
    expect(doc.statusHistory[0]).toMatchObject({ from: null, to: "New" });
    expect(doc.internalNotes).toHaveLength(0);
    expect(doc.name).toBe("Ravi Kumar");
    expect(doc.mobile).toBe("9876543210");
  });

  it("lets only one of two simultaneous updates win (the other gets 409) and keeps history consistent", async () => {
    const id = await make();
    const t = await asAdmin();
    const send = (status) => request(app).put(`/api/business-enquiries/admin/${id}`).set(auth(t)).send({ status, expectedStatus: "New" });
    const [a, b] = await Promise.all([send("Contacted"), send("Not Interested")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const doc = await BusinessEnquiry.findById(id).lean();
    expect(doc.statusHistory).toHaveLength(2);
    expect(doc.statusHistory[1].from).toBe("New");
    expect(doc.statusHistory[1].to).toBe(doc.status);
  });

  it("saves a follow-up date without a status change and rejects a bad date", async () => {
    const id = await make();
    const t = await asAdmin();
    const ok = await request(app).put(`/api/business-enquiries/admin/${id}`).set(auth(t)).send({ followUpDate: "2027-01-10" });
    expect(ok.status).toBe(200);
    const doc = await BusinessEnquiry.findById(id).lean();
    expect(new Date(doc.followUpDate).toISOString().slice(0, 10)).toBe("2027-01-10");
    expect(doc.statusHistory).toHaveLength(1);
    const bad = await request(app).put(`/api/business-enquiries/admin/${id}`).set(auth(t)).send({ followUpDate: "not-a-date" });
    expect(bad.status).toBe(400);
  });

  it("appends internal notes with the admin identity and keeps older notes", async () => {
    const id = await make();
    const t = await asAdmin();
    await request(app).post(`/api/business-enquiries/admin/${id}/notes`).set(auth(t)).send({ text: "Called, will revert" });
    await request(app).post(`/api/business-enquiries/admin/${id}/notes`).set(auth(t)).send({ text: "Second note" });
    const doc = await BusinessEnquiry.findById(id).lean();
    expect(doc.internalNotes.map((n) => n.text)).toEqual(["Called, will revert", "Second note"]);
    expect(doc.internalNotes[0].byName).toBe("Owner Admin");
  });

  it("rejects empty or over-long notes", async () => {
    const id = await make();
    const t = await asAdmin();
    expect((await request(app).post(`/api/business-enquiries/admin/${id}/notes`).set(auth(t)).send({ text: "  " })).status).toBe(400);
    expect((await request(app).post(`/api/business-enquiries/admin/${id}/notes`).set(auth(t)).send({ text: "x".repeat(2001) })).status).toBe(400);
  });

  it("returns 404 for a well-formed id that does not exist", async () => {
    const t = await asAdmin();
    const res = await request(app).put("/api/business-enquiries/admin/64b64b64b64b64b64b64b64b").set(auth(t)).send({ status: "Contacted" });
    expect(res.status).toBe(404);
  });
});

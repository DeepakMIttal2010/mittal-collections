import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import mongoose from "mongoose";
import request from "supertest";

// The consent version and the notice lock are replaced here, so that tests can
// try a draft version or an incomplete notice.
const consent = vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true"; // app-wide limiters only; this module's own limit ignores it
  return { version: "", noticeComplete: true };
});
vi.mock("../utils/customerReviewConsent.js", () => ({
  get CONSENT_VERSION() {
    return consent.version;
  },
  get NOTICE_COMPLETE() {
    return consent.noticeComplete;
  },
}));

import "./setup.js";
import app from "../app.js";
import CustomerReview from "../models/CustomerReview.js";
import CustomerReviewRate from "../models/CustomerReviewRate.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import Product from "../models/Product.js";
import Review from "../models/Review.js";
import Role from "../models/Role.js";
import { HOURLY_LIMIT, takeSubmissionSlot } from "../utils/customerReviewRate.js";
import { containsMobile, hashNetwork, hideText } from "../utils/customerReviewConfig.js";
import { FEEDBACK_ABOUT, buildFeedback, noticeIsComplete } from "../../client/src/config/customerFeedback.js";
import { createProduct, createUser, signToken } from "./helpers.js";

const URL = "/api/customer-reviews";
const body = (over = {}) => ({
  requestId: crypto.randomUUID(),
  type: "overall",
  rating: 5,
  content: "Very good shop",
  detailsConsent: true,
  consentVersion: consent.version,
  publishConsent: true,
  ...over,
});
const post = (b, ip = "203.0.113.5") => request(app).post(URL).set("X-Forwarded-For", `${ip}, 10.0.0.1`).send(b);
const open = () => {
  consent.version = "2027-01-v1";
  consent.noticeComplete = true;
  vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "true");
  vi.stubEnv("CUSTOMER_REVIEWS_HASH_SECRET", "test-hash-secret");
};
const tokenFor = async (over) => signToken(await createUser(over));
const staff = async (permissions) => {
  const role = await Role.create({ name: `Role ${crypto.randomUUID()}`, permissions });
  return tokenFor({ role: "admin", adminRole: role._id });
};
const as = (token) => ({
  get: (p) => request(app).get(URL + p).set("Authorization", `Bearer ${token}`),
  put: (p, b) => request(app).put(URL + p).set("Authorization", `Bearer ${token}`).send(b),
});
const make = async (over) => {
  const res = await post(body(over));
  expect(res.status).toBe(201);
  return CustomerReview.findOne({ reviewNo: res.body.reviewNo }).lean();
};
const fresh = (r) => CustomerReview.findById(r._id).lean();

beforeEach(open);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the switch", () => {
  it.each([undefined, "", "false", "TRUE", "1", "true "])("rejects and stores nothing when it is %j", async (value) => {
    vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", value);
    for (const b of [body(), body({ website: "bot" }), {}]) expect((await post(b)).status).toBe(503);
    expect(await CustomerReview.countDocuments()).toBe(0);
    expect(await CustomerReviewRate.countDocuments()).toBe(0);
  });

  it("stays closed when the rate-limit key is missing", async () => {
    vi.stubEnv("CUSTOMER_REVIEWS_HASH_SECRET", "");
    expect((await post(body())).status).toBe(503);
    expect(await CustomerReview.countDocuments()).toBe(0);
  });
});

describe("draft consent wording", () => {
  const expectClosed = async () => {
    expect(process.env.CUSTOMER_REVIEWS_ENABLED).toBe("true");
    expect(process.env.CUSTOMER_REVIEWS_HASH_SECRET).toBeTruthy();
    expect((await post(body())).status).toBe(503);
    expect(await CustomerReview.countDocuments()).toBe(0);
    expect(await CustomerReviewRate.countDocuments()).toBe(0);
  };

  it("the code as it is today opens only with the switch and the key", async () => {
    const real = await vi.importActual("../utils/customerReviewConsent.js");
    consent.version = real.CONSENT_VERSION;
    consent.noticeComplete = real.NOTICE_COMPLETE;
    const isOpen = async () => (await request(app).get(`${URL}/form`)).body.open;
    expect(await isOpen()).toBe(true);
    vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "");
    expect(await isOpen()).toBe(false);
    vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "true");
    vi.stubEnv("CUSTOMER_REVIEWS_HASH_SECRET", "");
    expect(await isOpen()).toBe(false);
  });

  it.each(["", undefined, "draft", "2026-12-draft", "2027-01-v1-draft", "2027-01-V1", "2027-01"])("keeps them closed for %j", async (version) => {
    consent.version = version;
    await expectClosed();
  });

  it.each([false, undefined, "true"])("keeps them closed with a final version while the privacy notice is incomplete (%j)", async (complete) => {
    expect(consent.version).toBe("2027-01-v1");
    consent.noticeComplete = complete;
    await expectClosed();
    expect((await request(app).get(`${URL}/form`)).body).toEqual({ success: true, open: false });
  });

  it("the server's notice lock may never be open while the notice has a gap", async () => {
    const real = await vi.importActual("../utils/customerReviewConsent.js");
    expect(real.NOTICE_COMPLETE && !noticeIsComplete()).toBe(false);
  });
});

describe("the website form", () => {
  const status = async () => {
    const res = await request(app).get(`${URL}/form`);
    expect(res.headers["cache-control"]).toBe("no-store");
    return res.body;
  };

  it("is told open or closed, and nothing else", async () => {
    expect(await status()).toEqual({ success: true, open: true });
    vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "false");
    expect(await status()).toEqual({ success: true, open: false });
    vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "true");
    consent.version = "2026-12-draft";
    expect(await status()).toEqual({ success: true, open: false });
  });

  // What the form really sends, so the two sides cannot drift apart.
  it.each(FEEDBACK_ABOUT.map((a) => a.key))("sends feedback about %s that is accepted and stays private", async (about) => {
    const values = { about, rating: 2, content: "रंग हल्का है", name: "", location: "", mobile: "+91 98765 43210", agree: true };
    const sent = { ...buildFeedback(values, { requestId: crypto.randomUUID(), language: "hi" }), consentVersion: consent.version };
    expect((await post(sent)).status).toBe(201);
    expect(await CustomerReview.findOne().lean()).toMatchObject({
      content: "रंग हल्का है", language: "hi", mobile: "9876543210", wantsReply: true, publishConsent: false, status: "pending", topics: sent.topics,
    });
  });

  it("stores the city and the permission to publish when the customer ticks it, still pending", async () => {
    const values = { about: "bedsheet", rating: 5, content: "Good", name: "Asha", location: "गाज़ियाबाद", mobile: "", agree: true, publish: true };
    const sent = { ...buildFeedback(values, { requestId: crypto.randomUUID(), language: "hi" }), consentVersion: consent.version };
    expect((await post(sent)).status).toBe(201);
    const doc = await CustomerReview.findOne().lean();
    expect(doc).toMatchObject({ location: "गाज़ियाबाद", publishConsent: true, consentVersion: consent.version, status: "pending", publishedAt: null });
    expect(doc.consentAt).toBeInstanceOf(Date);
  });

  it("is refused when the server already has a newer wording", async () => {
    consent.version = "2099-01-v1";
    const values = { about: "website", rating: 5, content: "Good", name: "", location: "", mobile: "", agree: true };
    expect((await post(buildFeedback(values, { requestId: crypto.randomUUID(), language: "en" }))).status).toBe(409);
    expect(await CustomerReview.countDocuments()).toBe(0);
  });
});

describe("submitting", () => {
  it("saves a guest review as pending and returns only a number", async () => {
    const res = await post(body({ name: "Asha", wantsReply: true, mobile: "+91 98765 43210", email: "Asha@Example.com" }));
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(["reviewNo", "success"]);
    const doc = await CustomerReview.findOne().lean();
    expect(doc).toMatchObject({ status: "pending", mobile: "9876543210", email: "asha@example.com", publishConsent: true });
    expect(doc.consentAt).toBeInstanceOf(Date);
    expect(doc.consentVersion).toBe("2027-01-v1");
    expect(doc).toMatchObject({ detailsConsentVersion: "2027-01-v1", isSeenByAdmin: false, closedAt: null, publishedAt: null, removalRequestedAt: null });
    expect(doc.detailsConsentAt).toEqual(doc.consentAt);
    expect(doc.history).toHaveLength(1);
    expect(doc.history[0]).toMatchObject({ action: "submitted", to: "pending" });
  });

  it("needs no name, mobile or email", async () => {
    await make({ name: undefined });
  });

  it("keeps Hindi text exactly", async () => {
    const doc = await make({ language: "hi", title: "बहुत बढ़िया", content: "चादर की क्वालिटी अच्छी है 👍\nधन्यवाद" });
    expect(doc).toMatchObject({ language: "hi", title: "बहुत बढ़िया", content: "चादर की क्वालिटी अच्छी है 👍\nधन्यवाद" });
  });

  it.each([
    ["array body", []],
    ["bad request id", { requestId: "1" }],
    ["object request id", { requestId: { $ne: "" } }],
    ["unknown type", { type: "shop" }],
    ["object type", { type: { $ne: "" } }],
    ["inherited type name", { type: "constructor" }],
    ["rating 0", { rating: 0 }],
    ["rating 6", { rating: 6 }],
    ["rating 4.5", { rating: 4.5 }],
    ["rating as text", { rating: "5" }],
    ["rating as array", { rating: [5] }],
    ["blank text", { content: "   " }],
    ["object text", { content: { $gt: "" } }],
    ["long text", { content: "a".repeat(2001) }],
    ["long title", { title: "a".repeat(121) }],
    ["object name", { name: { a: 1 } }],
    ["object city", { location: { a: 1 } }],
    ["long city", { location: "a".repeat(61) }],
    ["city with a number", { location: "Ghaziabad 201012" }],
    ["city with Hindi digits", { location: "९८७६५४३२१०" }],
    ["bad mobile", { wantsReply: true, mobile: "12345" }],
    ["object mobile", { wantsReply: true, mobile: { $ne: 1 } }],
    ["bad email", { wantsReply: true, email: "nope" }],
    ["topic of another type", { topics: ["bedsheets"] }],
    ["topics not a list", { topics: "trust" }],
    ["consent as text", { publishConsent: "true" }],
    ["no agreement to store details", { detailsConsent: undefined }],
    ["refused agreement", { detailsConsent: false }],
    ["agreement as text", { detailsConsent: "true" }],
    ["reply without contact", { wantsReply: true }],
    ["bad product id", { type: "product", product: "abc" }],
    ["unknown product", { type: "product", product: "665f00000000000000000001" }],
  ])("refuses %s", async (_label, over) => {
    const res = await post(Array.isArray(over) ? over : body(over));
    expect(res.status).toBe(400);
    expect(await CustomerReview.countDocuments()).toBe(0);
  });

  it("ignores fields a customer must not set", async () => {
    const doc = await make({ status: "approved", publicText: "x", reviewNo: "CR-MINE", history: [], detailsConsentVersion: "z", removalRequestedAt: new Date(), publishedAt: new Date(), isSeenByAdmin: true });
    expect(doc).toMatchObject({ status: "pending", publicText: null });
    expect(doc.reviewNo).not.toBe("CR-MINE");
    expect(doc).toMatchObject({ detailsConsentVersion: "2027-01-v1", removalRequestedAt: null, publishedAt: null, isSeenByAdmin: false });
  });

  it.each([undefined, "", "2026-12-draft", "2027-02-v1", ["2027-01-v1"]])("asks to reload when the form showed wording %j", async (consentVersion) => {
    expect((await post(body({ consentVersion }))).status).toBe(409);
    expect(await CustomerReview.countDocuments()).toBe(0);
    expect(await CustomerReviewRate.countDocuments()).toBe(0);
  });

  it("answers a retry of a saved review although the wording has changed since", async () => {
    const b = body();
    const first = await post(b);
    consent.version = "2027-02-v1";
    expect((await post(b)).body.reviewNo).toBe(first.body.reviewNo);
    expect((await CustomerReview.findOne().lean()).detailsConsentVersion).toBe("2027-01-v1");
  });

  it("drops contact details when no reply is wanted, even wrong ones", async () => {
    const doc = await make({ name: "Asha", mobile: "123", email: "asha@example.com", orderNumber: "MC1" });
    expect(doc).toMatchObject({ name: "Asha", mobile: "", email: "", orderNumber: "", wantsReply: false });
  });

  it("stores one record for a repeated and for a simultaneous request", async () => {
    const b = body();
    const both = await Promise.all([post(b), post(b), post(b)]);
    const again = await post(b);
    expect(new Set([...both, again].map((r) => r.body.reviewNo)).size).toBe(1);
    expect(again.status).toBe(200);
    expect(await CustomerReview.countDocuments()).toBe(1);
  });

  it("answers a filled honeypot like a success but stores nothing", async () => {
    const res = await post(body({ website: "http://spam" }));
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(["reviewNo", "success"]);
    expect(await CustomerReview.countDocuments()).toBe(0);
  });

  it("logs no customer text when saving fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(CustomerReview, "create").mockRejectedValue(new Error("secret 9876543210"));
    const res = await post(body());
    expect(res.status).toBe(500);
    expect(JSON.stringify([log.mock.calls, res.body])).not.toContain("9876543210");
  });
});

describe("rate limit", () => {
  it(`allows ${HOURLY_LIMIT} an hour per network, even in parallel, and other networks are unaffected`, async () => {
    const all = await Promise.all(Array.from({ length: HOURLY_LIMIT + 5 }, () => post(body())));
    expect(all.filter((r) => r.status === 201)).toHaveLength(HOURLY_LIMIT);
    const blocked = all.filter((r) => r.status === 429);
    expect(blocked).toHaveLength(5);
    expect(Number(blocked[0].headers["retry-after"])).toBeGreaterThan(0);
    expect(await CustomerReview.countDocuments()).toBe(HOURLY_LIMIT);
    expect((await post(body(), "198.51.100.9")).status).toBe(201);
  });

  it("is shared with a separate server process", async () => {
    for (let i = 0; i < HOURLY_LIMIT; i += 1) await takeSubmissionSlot("203.0.113.5");
    const { host, port, name } = mongoose.connection;
    const script = `
      import mongoose from "mongoose";
      import { takeSubmissionSlot } from "./utils/customerReviewRate.js";
      await mongoose.connect("mongodb://${host}:${port}/${name}");
      const same = await takeSubmissionSlot("203.0.113.5");
      const other = await takeSubmissionSlot("198.51.100.9");
      console.log(JSON.stringify([same.allowed, other.allowed]));
      await mongoose.disconnect();`;
    const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script], {
      cwd: fileURLToPath(new globalThis.URL("..", import.meta.url)),
    });
    expect(JSON.parse(stdout)).toEqual([false, true]);
  }, 30000);

  it("starts again in the next hour although the old counter has not been cleaned up", async () => {
    const at = Date.UTC(2026, 11, 30, 10, 59, 59, 999);
    for (let i = 0; i < HOURLY_LIMIT; i += 1) await takeSubmissionSlot("203.0.113.5", at);
    expect((await takeSubmissionSlot("203.0.113.5", at)).allowed).toBe(false);
    expect((await takeSubmissionSlot("203.0.113.5", at + 1)).allowed).toBe(true);
    expect(await CustomerReviewRate.countDocuments()).toBe(2);
  });

  it("never stores the address, and counts one IPv6 home as one network", async () => {
    await post(body());
    expect(JSON.stringify(await CustomerReviewRate.find().lean())).not.toContain("203.0.113.5");
    expect(JSON.stringify(await CustomerReview.find().lean())).not.toContain("203.0.113.5");
    expect(hashNetwork("2001:db8:1:1::1")).toBe(hashNetwork("2001:db8:1:1::2"));
    expect(hashNetwork("::ffff:203.0.113.5")).toBe(hashNetwork("203.0.113.5"));
  });
});

describe("who may see and moderate", () => {
  const calls = (id) => [
    ["get", "/admin"],
    ["get", `/admin/${id}`],
    ["put", `/${id}/status`, { status: "approved", expectedStatus: "pending" }],
    ["put", `/${id}/redact`, { hide: [] }],
    ["put", `/${id}/seen`],
    ["put", "/mark-all-read"],
  ];

  it("refuses anonymous visitors, customers, and staff who only have the product-review permission", async () => {
    const r = await make({ wantsReply: true, mobile: "9876543210" });
    const others = [
      ["customer", await tokenFor({}), 403],
      ["reviews staff", await staff(["reviews", "loyalty", "customers", "testimonials"]), 403],
    ];
    for (const [method, path, b] of calls(r._id)) {
      expect((await request(app)[method](URL + path).send(b)).status).toBe(401);
      for (const [who, token, status] of others) {
        const res = await as(token)[method](path, b);
        expect([who, path, res.status]).toEqual([who, path, status]);
        expect(JSON.stringify(res.body)).not.toContain("9876543210");
      }
    }
    expect((await fresh(r)).status).toBe("pending");
  });

  it("lets staff in once the owner grants the new permission, which does not open product reviews", async () => {
    const r = await make();
    const token = await staff(["customer-reviews"]);
    for (const [method, path, b] of calls(r._id)) expect((await as(token)[method](path, b)).status).toBe(200);
    expect((await request(app).get("/api/reviews/admin").set("Authorization", `Bearer ${token}`)).status).toBe(403);
  });

  it("has no public read route", async () => {
    const r = await make();
    for (const p of ["", `/${r._id}`, `/${r.reviewNo}`]) expect((await request(app).get(URL + p)).status).toBe(404);
  });
});

describe("moderation", () => {
  let admin;
  beforeEach(async () => {
    admin = as(await tokenFor({ role: "admin", name: "Owner" }));
  });
  const move = (r, expectedStatus, status, extra) => admin.put(`/${r._id}/status`, { status, expectedStatus, ...extra });

  it.each([1, 5])("approves a %i-star review the same way", async (rating) => {
    const r = await make({ rating, content: "honest words" });
    expect((await move(r, "pending", "approved")).status).toBe(200);
    expect((await fresh(r)).status).toBe("approved");
  });

  it("cannot approve without the customer's consent", async () => {
    const r = await make({ publishConsent: false });
    expect(r).toMatchObject({ consentAt: null, consentVersion: "" });
    expect((await move(r, "pending", "approved")).status).toBe(409);
    expect((await fresh(r)).status).toBe("pending");
  });

  it.each([
    ["the text", { content: "Call me on 98765 43210" }],
    ["the title", { title: "+91-98765-43210" }],
    ["the name", { name: "Asha 9876543210" }],
    ["the text in Hindi digits", { content: "मेरा नंबर ९८७६५ ४३२१०" }],
  ])("cannot approve while a mobile number is in %s", async (_label, over) => {
    const r = await make(over);
    expect((await move(r, "pending", "approved")).status).toBe(409);
    expect((await fresh(r)).status).toBe("pending");
  });

  it("can approve once the number is hidden, and then the number cannot come back", async () => {
    const r = await make({ content: "Nice sheet, call 98765 43210 for details" });
    const redact = (hide) => admin.put(`/${r._id}/redact`, { hide });
    expect((await redact(["98765 43210"])).status).toBe(200);
    expect((await move(r, "pending", "approved")).status).toBe(200);
    for (const hide of [[], ["Nice"]]) expect((await redact(hide)).status).toBe(409);
    expect((await fresh(r)).publicText).toBe("Nice sheet, call ••• for details");
    expect((await redact(["98765 43210", "Nice"])).status).toBe(200);
  });

  it("showing the number again at the same moment as the approval can never leave it public", async () => {
    for (let i = 0; i < 5; i += 1) {
      const r = await make({ content: "Nice sheet, call 9876543210" });
      await admin.put(`/${r._id}/redact`, { hide: ["9876543210"] });
      await Promise.all([move(r, "pending", "approved"), admin.put(`/${r._id}/redact`, { hide: [] })]);
      const now = await fresh(r);
      expect(now.status === "approved" && containsMobile(now.publicText ?? now.content)).toBe(false);
    }
  });

  it("does not mistake prices, sizes, PIN codes or dates for a mobile number", () => {
    for (const text of ["", null, "90x100 for Rs 990", "PIN 201012", "01-01-2027, 5 stars", "98765"]) expect(containsMobile(text)).toBe(false);
  });

  describe("on the website", () => {
    const shown = async () => {
      const res = await request(app).get(`${URL}/public`);
      expect(res.status).toBe(200);
      return res.body.reviews;
    };

    it("shows a review only with consent and approval, and only the agreed fields", async () => {
      const r = await make({ name: "Asha Gupta", location: "Ghaziabad", content: "Soft sheet", title: "T", rating: 4, wantsReply: true, mobile: "9876543210", email: "asha@example.com", orderNumber: "MC-77" });
      await make({ content: "private one", publishConsent: false });
      expect(await shown()).toEqual([]);
      await move(r, "pending", "approved");
      expect((await fresh(r)).publishedAt).toBeInstanceOf(Date);
      // Exact match: any extra field fails this test.
      const res = await request(app).get(`${URL}/public`);
      expect(res.body).toEqual({ success: true, reviews: [{ name: "Asha G.", location: "Ghaziabad", rating: 4, text: "Soft sheet" }] });
      for (const secret of ["9876543210", "asha@example.com", "MC-77", "Gupta", r.reviewNo, String(r._id)]) expect(res.text).not.toContain(secret);
    });

    it.each([
      ["moved back to pending", "pending", {}],
      ["rejected", "rejected", { reasonCode: "spam" }],
      ["deleted", "deleted", { reasonCode: "spam" }],
    ])("disappears at once when %s", async (_label, status, extra) => {
      const r = await make();
      await move(r, "pending", "approved");
      expect(await shown()).toHaveLength(1);
      expect((await move(r, "approved", status, extra)).status).toBe(200);
      expect(await shown()).toEqual([]);
      expect((await fresh(r)).publishedAt).toBeNull();
    });

    it("disappears at once when the customer asks for removal", async () => {
      const r = await make();
      await move(r, "pending", "approved");
      const requestedOn = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // today in India
      expect((await move(r, "approved", "deleted", { reasonCode: "customer_request", requestedOn })).status).toBe(200);
      expect(await shown()).toEqual([]);
    });

    it("shows the version with hidden words, never the original", async () => {
      const r = await make({ content: "Good, ask Ramesh at the shop" });
      await admin.put(`/${r._id}/redact`, { hide: ["Ramesh"] });
      await move(r, "pending", "approved");
      expect((await shown())[0].text).toBe("Good, ask ••• at the shop");
    });

    // Written straight to the database, past every check of the approval.
    it.each([
      ["no consent", { publishConsent: false }],
      ["not approved", { status: "pending" }],
      ["never published", { publishedAt: null }],
      ["removal requested", { removalRequestedAt: new Date() }],
      ["a mobile number in the text", { content: "call 98765-43210" }],
    ])("never shows a record with %s, whatever the database says", async (_label, over) => {
      const r = await make();
      await CustomerReview.collection.updateOne({ _id: r._id }, { $set: { status: "approved", publishedAt: new Date() } });
      expect(await shown()).toHaveLength(1);
      await CustomerReview.collection.updateOne({ _id: r._id }, { $set: over });
      expect(await shown()).toEqual([]);
    });

    it("a name that is really a number or an email address is shown as Customer", async () => {
      const r = await make();
      for (const name of ["9876543210", "asha@example.com"]) {
        await CustomerReview.collection.updateOne({ _id: r._id }, { $set: { status: "approved", publishedAt: new Date(), name } });
        expect((await shown())[0].name).toBe("Customer");
      }
    });

    it("still shows approved reviews while the form is closed, newest first, at most 20", async () => {
      const r = await make();
      const { _id, ...copy } = await CustomerReview.findById(r._id).select("+requestId").lean();
      await CustomerReview.collection.insertMany(
        Array.from({ length: 22 }, (_, i) => ({ ...copy, reviewNo: `CR-${i}`, requestId: `id-${i}`, content: `n${i}`, status: "approved", publishedAt: new Date(2027, 0, i + 1) })),
      );
      vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "false");
      const list = await shown();
      expect(list).toHaveLength(20);
      expect([list[0].text, list[19].text]).toEqual(["n21", "n2"]);
    });
  });

  it("needs a reason to reject or delete", async () => {
    const r = await make();
    for (const status of ["rejected", "deleted"]) {
      expect((await move(r, "pending", status)).status).toBe(400);
      expect((await move(r, "pending", status, { reasonCode: "negative" })).status).toBe(400);
      expect((await move(r, "pending", status, { reasonCode: "other", reason: "  " })).status).toBe(400);
      expect((await move(r, "pending", status, { reasonCode: "spam", reason: { a: 1 } })).status).toBe(400);
    }
    expect((await fresh(r)).history).toHaveLength(1);
  });

  it("records who, when, from, to and why through reject, restore, delete, restore", async () => {
    const r = await make();
    await move(r, "pending", "rejected", { reasonCode: "spam" });
    await move(r, "rejected", "pending");
    await move(r, "pending", "deleted", { reasonCode: "other", reason: "test entry" });
    expect((await move(r, "deleted", "approved")).status).toBe(400);
    await move(r, "deleted", "pending");
    const { history, content } = await fresh(r);
    expect(history.map((h) => [h.from, h.to, h.reasonCode, h.reason])).toEqual([
      [null, "pending", "", ""],
      ["pending", "rejected", "spam", ""],
      ["rejected", "pending", "", ""],
      ["pending", "deleted", "other", "test entry"],
      ["deleted", "pending", "", ""],
    ]);
    for (const h of history.slice(1)) {
      expect(h.byName).toBe("Owner");
      expect(h.by).toBeTruthy();
      expect(h.at).toBeInstanceOf(Date);
    }
    expect(content).toBe("Very good shop");
  });

  it("lets only one of two simultaneous decisions win", async () => {
    const r = await make();
    const res = await Promise.all([move(r, "pending", "approved"), move(r, "pending", "rejected", { reasonCode: "spam" })]);
    expect(res.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await fresh(r)).history).toHaveLength(2);
  });

  it("hides exact words publicly and keeps the original and the rating", async () => {
    const r = await make({ title: "Call 9876543210", content: "Ask Ravi on 9876543210. Colour faded.", rating: 2 });
    const res = await admin.put(`/${r._id}/redact`, { hide: ["9876543210", "Ravi"] });
    expect(res.body).toMatchObject({ publicTitle: "Call •••", publicText: "Ask ••• on •••. Colour faded." });
    const doc = await fresh(r);
    expect(doc).toMatchObject({ title: r.title, content: r.content, rating: 2 });
    expect(JSON.stringify(doc.history)).not.toContain("9876543210");
    await admin.put(`/${r._id}/redact`, { hide: [] });
    expect(await fresh(r)).toMatchObject({ publicTitle: null, publicText: null });
  });

  it("refuses to hide words that are not there, everything, or in a deleted review", async () => {
    const r = await make();
    for (const hide of [["not there"], ["Very good shop"], [""], ["V"], "Very", [{ $ne: 1 }], undefined]) {
      expect((await admin.put(`/${r._id}/redact`, { hide })).status).toBe(400);
    }
    await move(r, "pending", "deleted", { reasonCode: "spam" });
    expect((await admin.put(`/${r._id}/redact`, { hide: ["good"] })).status).toBe(409);
  });

  it("merges overlapping hidden pieces", () => {
    expect(hideText("abcdef", ["bcd", "cde"])).toBe("a•••f");
    expect(hideText("aaa b", ["aa"])).toBe("••• b");
  });

  it("the original words and rating are locked in the model", async () => {
    const r = await make();
    await CustomerReview.updateOne({ _id: r._id }, { $set: { content: "changed", rating: 1, publishConsent: false } });
    expect(await fresh(r)).toMatchObject({ content: r.content, rating: 5, publishConsent: true });
  });

  it("lists by page without contact details, hides deleted ones, and filters", async () => {
    const a = await make({ name: "Asha", wantsReply: true, mobile: "9876543210", email: "asha@example.com", rating: 1 });
    const b = await make({ type: "website", name: "Bilal (x)" });
    await move(b, "pending", "deleted", { reasonCode: "spam" });
    await make({ type: "service" });
    const list = async (q) => (await admin.get(`/admin${q}`)).body;

    const all = await list("");
    expect(all.total).toBe(2);
    expect(JSON.stringify(all)).not.toMatch(/9876543210|asha@example\.com|requestId/);
    expect((await list("?limit=1&page=2")).reviews[0]._id).toBe(String(a._id));
    expect((await list("?status=deleted")).reviews[0]._id).toBe(String(b._id));
    expect((await list("?rating=1")).total).toBe(1);
    expect((await list("?type=service")).total).toBe(1);
    expect((await list("?status=deleted&search=bilal%20(x)")).total).toBe(1);
    for (const q of ["?status=x", "?type=x", "?rating=9", "?page=0", "?limit=-1", "?status=pending&status=deleted", "?search=a&search=b"]) {
      expect((await admin.get(`/admin${q}`)).status).toBe(400);
    }
    const one = (await admin.get(`/admin/${a._id}`)).body;
    expect(one.review.mobile).toBe("9876543210");
    expect(one.review.requestId).toBeUndefined();
    expect(one.nextStatuses).toEqual(["approved", "rejected", "deleted"]);
  });

  it("handles a bad or unknown id", async () => {
    expect((await admin.get("/admin/abc")).status).toBe(400);
    expect((await admin.get("/admin/665f00000000000000000001")).status).toBe(404);
  });

  it("is also in the admin audit log, without the reason text", async () => {
    const r = await make();
    await move(r, "pending", "deleted", { reasonCode: "other", reason: "private words" });
    await vi.waitFor(async () => expect(await AdminAuditLog.countDocuments({ entity: "customer-reviews" })).toBe(1));
    expect(JSON.stringify(await AdminAuditLog.find().lean())).not.toContain("private words");
  });
});

it("an approved product review here changes no product rating or product review", async () => {
  const product = await createProduct();
  const before = await Product.findById(product._id).lean();
  const r = await make({ type: "product", product: String(product._id), rating: 1 });
  const admin = as(await tokenFor({ role: "admin" }));
  await admin.put(`/${r._id}/status`, { status: "approved", expectedStatus: "pending" });
  expect(await Product.findById(product._id).lean()).toEqual(before);
  expect(await Review.countDocuments()).toBe(0);
  const pub = await request(app).get(`/api/reviews/product/${product._id}`);
  expect(JSON.stringify(pub.body)).not.toContain("Very good shop");
});

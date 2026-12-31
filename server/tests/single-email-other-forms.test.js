import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import request from "supertest";

// Registration, newsletter, back-in-stock alert, business enquiry and customer review: the email field takes
// exactly one address. The mailer splits a recipient on "," and ";" (admin lists need that), so a stored list would be
// emailed to everyone in it. The REAL mailer runs here; only the HTTP call to Brevo is stubbed.
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
  process.env.BUSINESS_ENQUIRY_HASH_SECRET = "test-bq-hash-secret";
});
// In the real code the consent version is a draft and the notice is not complete, which keeps review submissions closed.
vi.mock("../utils/customerReviewConsent.js", () => ({ CONSENT_VERSION: "2027-01-v1", NOTICE_COMPLETE: true }));

import "./setup.js";
import app from "../app.js";
import BusinessEnquiry from "../models/BusinessEnquiry.js";
import CustomerReview from "../models/CustomerReview.js";
import Otp from "../models/Otp.js";
import StockAlert from "../models/StockAlert.js";
import Subscriber from "../models/Subscriber.js";
import { createProduct, createUser, signToken } from "./helpers.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
let ip = 0;
const post = (url, body) => request(app).post(url).set("User-Agent", UA).set("X-Forwarded-For", `203.0.113.${(ip += 1) % 250}, 10.0.0.1`).send(body);

const FORMS = {
  // The account is created only after the code is confirmed; until then the address sits in the pending code.
  registration: {
    model: Otp,
    field: "target",
    submit: (email) => post("/api/auth/register", { name: "आशा Sharma", email, mobile: "9876543210", password: "Secret123", language: "hi" }),
  },
  newsletter: { model: Subscriber, submit: (email) => post("/api/newsletter/subscribe", { email }) },
  "back-in-stock alert": {
    model: StockAlert,
    submit: async (email) => post(`/api/products/${(await createProduct({ stock: 0 }))._id}/notify`, { email }),
  },
  "business enquiry": {
    model: BusinessEnquiry,
    submit: (email) =>
      post("/api/business-enquiries", {
        requestId: crypto.randomUUID(), startedAt: Date.now() - 20000, website: "", name: "Ravi Kumar", mobile: "9876543210",
        businessName: "Kumar Textiles", email, city: "Meerut", state: "Uttar Pradesh", businessCategory: "Home Furnishing & Decor",
        enquiryType: "WEBSITE", description: "We sell bedsheets.", consent: true,
      }),
  },
  "customer review": {
    model: CustomerReview,
    submit: (email) =>
      post("/api/customer-reviews", {
        requestId: crypto.randomUUID(), type: "overall", rating: 5, content: "Very good shop", detailsConsent: true,
        consentVersion: "2027-01-v1", publishConsent: true, wantsReply: true, email,
      }),
  },
};

const REJECTED = {
  comma: "a@example.com,b@example.org",
  "comma and space": "a@example.com, b@example.org",
  semicolon: "a@example.com;b@example.org",
  "trailing comma": "a@example.com,",
  "two @ signs": "a@b@example.com",
  "display name form": "Ravi<ravi@example.com>",
  "NUL inside": "a\u0000b@example.com",
  "newline inside": "a@example.com\nbcc:b@example.org",
  "text-direction character": "a\u202eb@example.com",
  "one address over 254 characters": `${"a".repeat(250)}@example.com`,
  "a long list": Array.from({ length: 30 }, (_, i) => `${i}@a.io`).join(","),
  "no @": "not-an-email",
  "no domain dot": "a@example",
};
const ACCEPTED = ["ravi@example.com", "Ravi.Sharma+shop@mail.example.co.in", "o'brien@example.com", "a_b-c@ex-ample.com"];

let recipients; // every address Brevo was asked to send to
beforeEach(() => {
  recipients = [];
  vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "true");
  vi.stubEnv("CUSTOMER_REVIEWS_HASH_SECRET", "test-hash-secret");
  vi.stubEnv("ADMIN_NOTIFICATION_EMAIL", "");
  vi.stubGlobal("fetch", vi.fn(async (_url, { body }) => {
    recipients.push(...JSON.parse(body).to.map((t) => t.email));
    return { ok: true, status: 201, json: async () => ({ messageId: `<${crypto.randomUUID()}@example.test>` }) };
  }));
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 50)); // background log writes
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each(Object.entries(FORMS))("%s: exactly one address", (_name, { model, submit, field = "email" }) => {
  it.each(Object.entries(REJECTED))("%s is refused and nothing is saved", async (_label, email) => {
    const res = await submit(email);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Please enter a valid email address");
    expect(await model.countDocuments()).toBe(0);
  });

  it("ordinary single addresses are still saved, in lower case", async () => {
    for (const email of ACCEPTED) {
      const res = await submit(email);
      expect(res.body.success, `${email}: ${res.body.message}`).toBe(true);
      expect(await model.countDocuments({ [field]: email.toLowerCase() }), email).toBe(1);
    }
  });
});

describe.each(["registration", "newsletter", "back-in-stock alert"])("%s: empty and non-text values", (name) => {
  it.each(["", "   ", null, 5, { $ne: "" }, ["a@example.com"]])("%j is refused, nothing is saved or sent", async (email) => {
    expect((await FORMS[name].submit(email)).status).toBe(400);
    expect(await FORMS[name].model.countDocuments()).toBe(0);
    expect(recipients).toEqual([]);
  });
});

describe("spaces around the address", () => {
  it("registration trims them: one code, to the clean address", async () => {
    const res = await FORMS.registration.submit("  Asha@Example.com ");
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("asha@example.com");
    expect(recipients).toEqual(["asha@example.com"]);
  });

  // As before this check was shared. Browsers already trim an email field.
  it.each(["newsletter", "back-in-stock alert"])("%s refuses them", async (name) => {
    expect((await FORMS[name].submit(" asha@example.com ")).status).toBe(400);
    expect(await FORMS[name].model.countDocuments()).toBe(0);
  });
});

describe("one signup, one recipient", () => {
  const LIST = "x1@example.org,x2@example.org";

  it.each([LIST, LIST.replace(",", ";")])("registration sends no code to the list %s", async (email) => {
    expect((await FORMS.registration.submit(email)).status).toBe(400);
    expect(recipients).toEqual([]);
  });

  it("a newsletter reaches the real subscriber and nobody from a refused list", async () => {
    await FORMS.newsletter.submit(LIST);
    await FORMS.newsletter.submit("real@example.com");
    const token = signToken(await createUser({ role: "admin" }));
    const res = await request(app).post("/api/newsletter/send").set("Authorization", `Bearer ${token}`).send({ subject: "Hello", html: "<p>News</p>" });
    expect(res.status).toBe(200);
    expect(recipients).toEqual(["real@example.com"]);
  });

  it("a restock email reaches the real subscriber and nobody from a refused list", async () => {
    const product = await createProduct({ stock: 0 });
    for (const email of [LIST, "real@example.com"]) await post(`/api/products/${product._id}/notify`, { email });
    const token = signToken(await createUser({ role: "admin" }));
    const res = await request(app).put(`/api/products/${product._id}`).set("Authorization", `Bearer ${token}`)
      .field("name", product.name).field("description", product.description).field("price", String(product.price))
      .field("category", product.category.toString()).field("stock", "5").field("existingImages", JSON.stringify([product.image]));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(recipients).toContain("real@example.com"), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 200));
    expect(recipients).toEqual(["real@example.com"]);
  });
});

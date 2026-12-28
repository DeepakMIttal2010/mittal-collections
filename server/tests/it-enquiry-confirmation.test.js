import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// The mailer is mocked: no real email is ever sent from a test.
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
  process.env.IT_ENQUIRY_NOTIFY_BCC = "it-bcc@example.test";
});
vi.mock("../config/mailer.js", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  parseEmailList: (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean),
}));

import "./setup.js";
import app from "../app.js";
import { sendEmail } from "../config/mailer.js";
import ContactMessage from "../models/ContactMessage.js";
import { MAIL_TYPES } from "../utils/mailTypes.js";
import { IT_WHATSAPP_URL, buildItConfirmationEmail } from "../utils/itEnquiryConfirmation.js";
import { BUSINESS_WHATSAPP_NUMBER } from "../../client/src/config/businessContact.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
const body = (over = {}) => ({
  name: "Typed Name http://evil.example",
  email: "customer@example.test",
  mobile: "5550001234",
  subject: "IT Services Enquiry",
  message: "Country: India\nBusiness: Typed Traders\nService: SEO\nBudget: -\n\nTyped message http://evil.example",
  ...over,
});
const post = (b) => request(app).post("/api/contact").set("User-Agent", UA).send(b);
const sent = (type) => sendEmail.mock.calls.map((c) => c[0]).filter((a) => a.meta.type === type);
const customer = () => sent("it_enquiry_confirmation");
const alerts = () => sent("admin_it_enquiry");
const waitFor = (fn, n) => vi.waitFor(() => expect(fn()).toHaveLength(n));
const settle = () => new Promise((r) => setTimeout(r, 80));

let logSpy, errSpy;
beforeEach(() => {
  sendEmail.mockReset();
  sendEmail.mockResolvedValue(undefined);
  logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("IT enquiry: confirmation email to the customer", () => {
  it("goes to the customer only, never copied to anyone, beside the business alert", async () => {
    expect((await post(body())).status).toBe(201);
    await waitFor(customer, 1);
    const [mail] = customer();
    expect(mail.to).toBe("customer@example.test");
    expect(mail.bcc).toBeUndefined();
    expect(alerts()).toHaveLength(1);
    expect(MAIL_TYPES).toContain("it_enquiry_confirmation");
  });

  it("repeats nothing that was typed in the form", async () => {
    await post(body());
    await waitFor(customer, 1);
    const { subject, html, text } = customer()[0];
    for (const typed of ["Typed", "evil.example", "5550001234", "customer@example.test"]) expect(subject + html + text).not.toContain(typed);
  });

  it("one address gets one confirmation in 24 hours; every enquiry still alerts the business", async () => {
    await post(body());
    await waitFor(customer, 1);
    await post(body({ email: "CUSTOMER@example.test" }));
    await waitFor(alerts, 2);
    await settle();
    expect(customer()).toHaveLength(1);
    await post(body({ email: "other@example.test" }));
    await waitFor(customer, 2);
  });

  it("is sent again once the earlier enquiry is older than a day", async () => {
    await ContactMessage.collection.insertOne({ ...body(), createdAt: new Date(Date.now() - 25 * 3600 * 1000) });
    await post(body());
    await waitFor(customer, 1);
  });

  it("is not sent for shop, Accounting or rejected messages", async () => {
    await post(body({ subject: "Order query" }));
    await post(body({ subject: "Accounting Services Enquiry" }));
    expect((await post(body({ email: "bad" }))).status).toBe(400);
    await settle();
    expect(customer()).toHaveLength(0);
  });

  it("alert and confirmation fail independently; the enquiry stays saved and nothing personal is logged", async () => {
    for (const failing of ["admin_it_enquiry", "it_enquiry_confirmation"]) {
      sendEmail.mockReset();
      await ContactMessage.deleteMany({});
      sendEmail.mockImplementation(async ({ meta }) => {
        if (meta.type === failing) throw Object.assign(new Error("failed for customer@example.test"), { name: "BrevoError" });
      });
      const res = await post(body());
      expect(res.status).toBe(201);
      await waitFor(customer, 1);
      await settle();
      expect(alerts()).toHaveLength(1);
      expect(await ContactMessage.countDocuments({})).toBe(1);
    }
    const logged = JSON.stringify([...errSpy.mock.calls, ...logSpy.mock.calls]);
    expect(logged).toContain("BrevoError");
    for (const s of ["customer@example.test", "Typed"]) expect(logged).not.toContain(s);
  });

  it("content: English and Hindi, password warning, IT privacy policy, same WhatsApp line as the site", () => {
    const { html, text } = buildItConfirmationEmail();
    for (const part of [html, text]) {
      for (const s of ["We have received your enquiry", "हमें आपकी पूछताछ मिल गई है", "Please do not email passwords", "did not send this enquiry", "/policies/it-services-privacy-policy", IT_WHATSAPP_URL]) expect(part).toContain(s);
      expect(part).not.toMatch(/free|₹|guarantee|within \d+/i);
    }
    expect(IT_WHATSAPP_URL).toBe(`https://wa.me/${BUSINESS_WHATSAPP_NUMBER}`);
    expect(html).not.toMatch(/<script|<img|undefined/);
  });
});

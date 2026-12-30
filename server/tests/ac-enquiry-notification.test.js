import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// The mailer is mocked: no real email is ever sent from a test, and every address here is a fake one.
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
  process.env.AC_ENQUIRY_NOTIFY_BCC = "ac-bcc@example.test";
  process.env.IT_ENQUIRY_NOTIFY_BCC = "it-bcc@example.test";
  delete process.env.AC_ENQUIRY_NOTIFY_TO;
  delete process.env.IT_ENQUIRY_NOTIFY_TO;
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
import { AC_ENQUIRY_SUBJECT, buildAcEnquiryEmail, parseAcEnquiryMessage } from "../utils/acEnquiryNotification.js";
// The real payload builder of the public form, so the two sides cannot drift apart.
import { buildAcEnquiryPayload, AC_ENQUIRY_SUBJECT as CLIENT_SUBJECT } from "../../client/src/config/accountingServices.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
const ID = "5b9f2c1e-8a47-4c3d-9e10-0a1b2c3d4e5f";

const acBody = (over = {}) => ({
  ...buildAcEnquiryPayload({
    name: "Test Person",
    businessName: "Test Traders",
    mobile: "5550001234",
    email: "test.person@example.test",
    businessType: "Retail shop",
    service: "Tally Prime entry / maintenance",
    details: "Need monthly entry.\nPlease call after 5pm.",
  }),
  ...over,
});
const itBody = () => ({
  name: "IT Person",
  email: "it.person@example.test",
  mobile: "5550005678",
  subject: "IT Services Enquiry",
  message: "Country: Canada\nBusiness: Test Co\nService: SEO\nBudget: -\n\nWebsite please",
});

const post = (body) => request(app).post("/api/contact").set("User-Agent", UA).send(body);
const settle = () => new Promise((r) => setTimeout(r, 50));
// Business alerts only; the customer confirmations (Accounting and IT) have their own test files.
const alerts = () => sendEmail.mock.calls.filter(([a]) => a.meta.type.startsWith("admin_"));
const sentOnce = () => vi.waitFor(() => expect(alerts()).toHaveLength(1));

let logSpy, errSpy;
beforeEach(() => {
  sendEmail.mockReset();
  sendEmail.mockResolvedValue(undefined);
  logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  logSpy.mockRestore();
  errSpy.mockRestore();
});

describe("Accounting enquiry notification email", () => {
  it("the server recognises exactly the subject the public form sends", () => {
    expect(AC_ENQUIRY_SUBJECT).toBe(CLIENT_SUBJECT);
  });

  it("is sent after the enquiry is saved, to the business mailbox with its own BCC", async () => {
    let savedWhenSent = null;
    sendEmail.mockImplementation(async () => {
      savedWhenSent = await ContactMessage.countDocuments({});
    });
    const res = await post(acBody());
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, message: "Message sent successfully" });
    await sentOnce();
    await vi.waitFor(() => expect(savedWhenSent).toBe(1));

    const arg = sendEmail.mock.calls[0][0];
    expect(arg.to).toEqual(["info@mittalcollections.com"]);
    expect(arg.bcc).toEqual(["ac-bcc@example.test"]);
    expect(arg.subject).toBe("New Accounting Services Enquiry – Tally Prime entry / maintenance");
    expect(arg.meta.type).toBe("admin_ac_enquiry");
    expect(MAIL_TYPES).toContain("admin_ac_enquiry");
  });

  it("contains every enquiry detail in the HTML and the plain-text part", async () => {
    await post(acBody());
    await sentOnce();
    const { html, text } = sendEmail.mock.calls[0][0];
    const saved = await ContactMessage.findOne({});
    for (const piece of ["Test Person", "test.person@example.test", "5550001234", "Test Traders", "Retail shop", "Tally Prime entry / maintenance", "Need monthly entry.", "Please call after 5pm.", String(saved._id), "IST"]) {
      expect(html, `html: ${piece}`).toContain(piece);
      expect(text, `text: ${piece}`).toContain(piece);
    }
    expect(text).not.toMatch(/<[a-z]+/i);
  });

  it("an IT enquiry still sends only the IT email, and an ordinary shop message sends none", async () => {
    await post(itBody());
    await sentOnce();
    const arg = sendEmail.mock.calls[0][0];
    expect(arg.meta.type).toBe("admin_it_enquiry");
    expect(arg.bcc).toEqual(["it-bcc@example.test"]);
    expect(arg.subject).toBe("New IT Services Enquiry – SEO");

    const res = await post(acBody({ subject: "Order query", message: "Where is my order?" }));
    expect(res.status).toBe(201);
    await settle();
    expect(alerts()).toHaveLength(1);
    expect(await ContactMessage.countDocuments({})).toBe(2);
  });

  it("a rejected enquiry is neither saved nor emailed", async () => {
    expect((await post(acBody({ email: "not-an-email" }))).status).toBe(400);
    expect((await post(acBody({ name: "" }))).status).toBe(400);
    await settle();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await ContactMessage.countDocuments({})).toBe(0);
  });

  it("a failing email keeps the enquiry, shows the customer success, and logs nothing personal", async () => {
    sendEmail.mockRejectedValue(Object.assign(new Error("failed for test.person@example.test 5550001234"), { name: "BrevoError" }));
    const res = await post(acBody());
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    await vi.waitFor(() => expect(errSpy).toHaveBeenCalled());
    await settle();
    expect(await ContactMessage.countDocuments({})).toBe(1);

    const logged = JSON.stringify([...errSpy.mock.calls, ...logSpy.mock.calls]);
    expect(logged).toContain("Accounting enquiry notification failed");
    expect(logged).toContain("BrevoError");
    expect(logged).not.toContain("Submit Message Error");
    for (const secret of ["Test Person", "test.person@example.test", "5550001234", "Test Traders", "Need monthly entry"]) {
      expect(logged, `log must not contain: ${secret}`).not.toContain(secret);
    }
  });

  it("the customer is answered while the email is still pending", async () => {
    let release;
    sendEmail.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    // An address no other test uses: a confirmation held back at once would be logged too.
    const res = await post(acBody({ email: "pending@example.test" }));
    expect(res.status).toBe(201);
    await sentOnce();
    expect(logSpy).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
  });

  describe("duplicate protection", () => {
    it("a retry with the same requestId is saved and emailed once", async () => {
      expect((await post(acBody({ requestId: ID }))).status).toBe(201);
      expect((await post(acBody({ requestId: ID.toUpperCase() }))).status).toBe(201);
      await settle();
      expect(await ContactMessage.countDocuments({})).toBe(1);
      expect(alerts()).toHaveLength(1);
    });

    it("two simultaneous submits with the same requestId give one record and one email", async () => {
      await ContactMessage.init(); // the unique index must exist before the race
      const [a, b] = await Promise.all([post(acBody({ requestId: ID })), post(acBody({ requestId: ID }))]);
      expect([a.status, b.status]).toEqual([201, 201]);
      await settle();
      expect(await ContactMessage.countDocuments({})).toBe(1);
      expect(alerts()).toHaveLength(1);
    });

    it("enquiries without a requestId are separate, and store no requestId field", async () => {
      await post(acBody());
      await post(acBody());
      await vi.waitFor(() => expect(alerts()).toHaveLength(2));
      const raw = await ContactMessage.collection.find({}).toArray();
      expect(raw).toHaveLength(2);
      for (const doc of raw) expect("requestId" in doc).toBe(false);
    });
  });

  describe("email content and recipient safety", () => {
    it("escapes HTML in customer fields", () => {
      const { html } = buildAcEnquiryEmail({
        _id: "id1", name: "<script>alert(1)</script>", email: "n@example.test",
        message: "Business: <img src=x onerror=1>\nBusiness type: -\nService needed: <b>X</b>\n\n<a href=\"javascript:1\">click</a>",
        createdAt: new Date(),
      });
      for (const raw of ["<script", "<img", "<b>", "<a "]) expect(html.toLowerCase(), raw).not.toContain(raw);
      expect(html).toContain("&lt;script&gt;");
    });

    it("the subject stays one short line whatever the service text contains", () => {
      const subjectFor = (service) =>
        buildAcEnquiryEmail({ _id: "id", name: "N", email: "n@example.test", message: `Service needed: ${service}\n\nbody`, createdAt: new Date() }).subject;
      expect(subjectFor("GST\u2028Bcc: a@example.test")).not.toMatch(/[\r\n\u2028\u2029]/);
      expect(subjectFor("GST\r\nBcc: a@example.test")).toBe("New Accounting Services Enquiry – GST");
      expect(subjectFor("A".repeat(500)).length).toBeLessThan(140);
      expect(subjectFor("-")).toBe("New Accounting Services Enquiry – General enquiry");
    });

    it("label-like lines typed into the details cannot replace the real values", () => {
      const p = parseAcEnquiryMessage("Business: Real Co\nBusiness type: Trader\nService needed: MIS\n\nBusiness: Fake\nService needed: Fake");
      expect(p).toMatchObject({ business: "Real Co", businessType: "Trader", service: "MIS" });
      expect(p.details).toContain("Business: Fake");
    });

    it("recipients never come from the request", async () => {
      await post(acBody({ to: "attacker@example.test", bcc: "attacker@example.test" }));
      await sentOnce();
      const { to, bcc } = sendEmail.mock.calls[0][0];
      expect([...to, ...bcc]).toEqual(["info@mittalcollections.com", "ac-bcc@example.test"]);
    });

    it("AC_ENQUIRY_NOTIFY_TO overrides the default (comma-separated); BCC is optional", async () => {
      const bcc = process.env.AC_ENQUIRY_NOTIFY_BCC;
      process.env.AC_ENQUIRY_NOTIFY_TO = "first@example.test, second@example.test";
      delete process.env.AC_ENQUIRY_NOTIFY_BCC;
      try {
        await post(acBody());
        await sentOnce();
        const arg = sendEmail.mock.calls[0][0];
        expect(arg.to).toEqual(["first@example.test", "second@example.test"]);
        expect(arg.bcc).toEqual([]);
      } finally {
        delete process.env.AC_ENQUIRY_NOTIFY_TO;
        process.env.AC_ENQUIRY_NOTIFY_BCC = bcc;
      }
    });
  });
});

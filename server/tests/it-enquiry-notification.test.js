import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// Rate limits are read at module load; keep them out of the way. The mailer is mocked:
// no real email is ever sent from a test, and the BCC address here is a fake one.
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
  process.env.IT_ENQUIRY_NOTIFY_BCC = "owner-bcc@example.test";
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
import { buildItEnquiryEmail, parseItEnquiryMessage } from "../utils/itEnquiryNotification.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";

const itBody = (over = {}) => ({
  name: "Test Person",
  email: "test.person@example.test",
  mobile: "+1 555 123 4567",
  subject: "IT Services Enquiry",
  message: "Country: Canada\nBusiness: Test Co\nService: Business Website Development\nBudget: Under 15000\n\nWe need a simple website.\nPlease call after 5pm.",
  ...over,
});

const post = (body) => request(app).post("/api/contact").set("User-Agent", UA).send(body);
// Business alerts only; the customer's confirmation has its own test file.
const alerts = () => sendEmail.mock.calls.filter(([a]) => a.meta.type !== "it_enquiry_confirmation");
const settle = () => new Promise((r) => setTimeout(r, 25));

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

describe("IT enquiry notification email", () => {
  it("is sent after the enquiry is saved, to the business mailbox with the BCC from the environment", async () => {
    let savedWhenSent = null;
    sendEmail.mockImplementation(async () => {
      savedWhenSent = await ContactMessage.countDocuments({});
    });

    const res = await post(itBody());
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    await vi.waitFor(() => expect(alerts()).toHaveLength(1));
    await vi.waitFor(() => expect(savedWhenSent).not.toBeNull()); // the mock counts asynchronously

    expect(savedWhenSent).toBe(1); // the enquiry already existed in the database
    expect(await ContactMessage.countDocuments({})).toBe(1);

    const arg = sendEmail.mock.calls[0][0];
    expect(arg.to).toEqual(["info@mittalcollections.com"]);
    expect(arg.bcc).toEqual(["owner-bcc@example.test"]);
    expect(arg.subject).toBe("New IT Services Enquiry – Business Website Development");
    expect(arg.meta.type).toBe("admin_it_enquiry");
    expect(MAIL_TYPES).toContain("admin_it_enquiry");
  });

  it("contains the enquiry details in both the HTML and the plain-text fallback", async () => {
    await post(itBody());
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalled());
    const { html, text } = sendEmail.mock.calls[0][0];
    const saved = await ContactMessage.findOne({});

    for (const piece of ["Test Person", "test.person@example.test", "+1 555 123 4567", "Test Co", "Canada", "Business Website Development", "Under 15000", "We need a simple website.", "Please call after 5pm.", String(saved._id)]) {
      expect(html, `html: ${piece}`).toContain(piece);
      expect(text, `text: ${piece}`).toContain(piece);
    }
    expect(html).toMatch(/IST/);
    expect(text).toMatch(/Received: .* IST/);
    expect(html).toContain("<table");
    expect(text).not.toMatch(/<[a-z]+/i); // plain text really is plain
  });

  it("is NOT sent for ordinary shop messages", async () => {
    const res = await post(itBody({ subject: "Order query", message: "Where is my order?" }));
    expect(res.status).toBe(201);
    await settle();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await ContactMessage.countDocuments({})).toBe(1);
  });

  it("is not sent when the enquiry is rejected (nothing is saved)", async () => {
    const res = await post(itBody({ email: "not-an-email" }));
    expect(res.status).toBe(400);
    const res2 = await post(itBody({ name: "" }));
    expect(res2.status).toBe(400);
    await settle();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await ContactMessage.countDocuments({})).toBe(0);
  });

  it("a failing email never loses the enquiry nor makes the customer see an error", async () => {
    sendEmail.mockRejectedValue(Object.assign(new Error("Brevo send failed (401): secret details test.person@example.test"), { name: "BrevoError" }));

    const res = await post(itBody());
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, message: "Message sent successfully" });
    await vi.waitFor(() => expect(errSpy).toHaveBeenCalled());

    const saved = await ContactMessage.find({});
    expect(saved).toHaveLength(1);
    expect(saved[0].subject).toBe("IT Services Enquiry");
  });

  it("logs only the record id and the error class: no name, email, phone, message or error text", async () => {
    sendEmail.mockRejectedValueOnce(Object.assign(new Error("failure test.person@example.test +1 555 123 4567 We need a simple website."), { name: "BrevoError" }));
    await post(itBody());
    await vi.waitFor(() => expect(errSpy).toHaveBeenCalled());
    await post(itBody({ message: "Country: India\nBusiness: Other Co\nService: SEO\nBudget: -\n\nSecond enquiry body" }));
    await vi.waitFor(() => expect(logSpy).toHaveBeenCalled());

    const logged = JSON.stringify([...errSpy.mock.calls, ...logSpy.mock.calls]);
    for (const secret of ["Test Person", "test.person@example.test", "555 123 4567", "We need a simple website", "Second enquiry body", "Other Co", "owner-bcc@example.test", "api-key"]) {
      expect(logged, `log must not contain: ${secret}`).not.toContain(secret);
    }
    expect(logged).toContain("BrevoError");
  });

  describe("duplicate protection (requestId)", () => {
    const ID = "5b9f2c1e-8a47-4c3d-9e10-0a1b2c3d4e5f";

    it("the same requestId is saved and emailed only once", async () => {
      const first = await post(itBody({ requestId: ID }));
      const second = await post(itBody({ requestId: ID.toUpperCase() }));
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body.success).toBe(true);
      await settle();
      expect(await ContactMessage.countDocuments({})).toBe(1);
      expect(alerts()).toHaveLength(1);
    });

    it("two simultaneous submits with the same requestId still give one record and one email", async () => {
      const [a, b] = await Promise.all([post(itBody({ requestId: ID })), post(itBody({ requestId: ID }))]);
      expect(a.status).toBe(201);
      expect(b.status).toBe(201);
      await settle();
      expect(await ContactMessage.countDocuments({})).toBe(1);
      expect(alerts()).toHaveLength(1);
    });

    it("different requestIds, or none, are separate enquiries", async () => {
      await post(itBody({ requestId: ID }));
      await post(itBody({ requestId: "6c0a3d2f-9b58-4d4e-8f21-1b2c3d4e5f60" }));
      await post(itBody());
      await post(itBody({ requestId: "not-a-uuid" }));
      await vi.waitFor(() => expect(alerts()).toHaveLength(4));
      expect(await ContactMessage.countDocuments({})).toBe(4);
    });

    it("the requestId is not exposed by default reads of the messages", async () => {
      await post(itBody({ requestId: ID }));
      const doc = await ContactMessage.findOne({}).lean();
      expect(doc.requestId).toBeUndefined();
    });
  });

  describe("email content safety", () => {
    it("escapes HTML in every customer field", async () => {
      await post(itBody({
        name: "<script>alert(1)</script>",
        message: "Country: <b>X</b>\nBusiness: <img src=x onerror=1>\nService: SEO\nBudget: -\n\n<a href=\"javascript:1\">click</a>",
      }));
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalled());
      const { html } = sendEmail.mock.calls[0][0];
      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<img src=x");
      expect(html).not.toContain('<a href="javascript');
      expect(html).toContain("&lt;script&gt;");
    });

    it("the subject is a single clean line even if the service text tries to inject headers", () => {
      const { subject } = buildItEnquiryEmail({
        _id: "id1",
        name: "N",
        email: "n@example.test",
        message: "Service: SEO\r\nBcc: attacker@example.test\n\nbody",
        createdAt: new Date(),
      });
      expect(subject).not.toMatch(/[\r\n]/);
      expect(subject.startsWith("New IT Services Enquiry – ")).toBe(true);
      const { subject: s2 } = buildItEnquiryEmail({ _id: "id2", name: "N", email: "n@example.test", message: "Country: -\nService: X\r\nBcc: a@b.c\n\nbody".replace("X\r\nBcc: a@b.c", "A".repeat(500)), createdAt: new Date() });
      expect(s2.length).toBeLessThan(140);
    });

    it("recipients come only from server configuration, never from the request", async () => {
      await post(itBody({ to: "attacker@example.test", bcc: "attacker@example.test", email: "customer@example.test" }));
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalled());
      const arg = sendEmail.mock.calls[0][0];
      expect(JSON.stringify([arg.to, arg.bcc])).not.toContain("attacker@example.test");
      expect(JSON.stringify([arg.to, arg.bcc])).not.toContain("customer@example.test");
    });

    it("label-like lines typed into the details cannot replace the real header values", () => {
      const p = parseItEnquiryMessage("Country: India\nBusiness: Real Co\nService: SEO\nBudget: 1\n\nCountry: Fake\nService: Fake");
      expect(p.country).toBe("India");
      expect(p.service).toBe("SEO");
      expect(p.details).toContain("Country: Fake");
    });
  });

  describe("timing and failure isolation", () => {
    it("the customer gets the 201 while the notification is still pending (answer before notify)", async () => {
      let release;
      sendEmail.mockImplementation(() => new Promise((resolve) => { release = resolve; }));

      // this resolves even though the mailer promise has not settled: the response never waits for the email
      const res = await post(itBody());
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      await vi.waitFor(() => expect(alerts()).toHaveLength(1));
      expect(logSpy).not.toHaveBeenCalled(); // "notification sent" is not logged yet: the notify step is still pending

      release();
      await vi.waitFor(() => expect(logSpy.mock.calls.filter(([m]) => m === "IT enquiry notification sent")).toHaveLength(1));
    });

    it("a failing mailer never reaches the outer error handler (no second response, no 500)", async () => {
      sendEmail.mockRejectedValue(Object.assign(new Error("boom"), { name: "BrevoError" }));
      const res = await post(itBody());
      expect(res.status).toBe(201);
      await vi.waitFor(() => expect(errSpy).toHaveBeenCalled());
      await settle();

      const firstArgs = errSpy.mock.calls.map((c) => String(c[0]));
      expect(firstArgs.filter((a) => a.includes("Submit Message Error"))).toHaveLength(0);
      expect(firstArgs.filter((a) => a.includes("IT enquiry notification failed"))).toHaveLength(1);
      expect(await ContactMessage.countDocuments({})).toBe(1);
    });
  });

  describe("recipient configuration", () => {
    const withEnv = async (patch, fn) => {
      const saved = { to: process.env.IT_ENQUIRY_NOTIFY_TO, bcc: process.env.IT_ENQUIRY_NOTIFY_BCC };
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      try {
        await fn();
      } finally {
        if (saved.to === undefined) delete process.env.IT_ENQUIRY_NOTIFY_TO; else process.env.IT_ENQUIRY_NOTIFY_TO = saved.to;
        if (saved.bcc === undefined) delete process.env.IT_ENQUIRY_NOTIFY_BCC; else process.env.IT_ENQUIRY_NOTIFY_BCC = saved.bcc;
      }
    };

    it("without a BCC variable the email still goes to the business mailbox, with an empty BCC list", async () => {
      await withEnv({ IT_ENQUIRY_NOTIFY_BCC: undefined }, async () => {
        const res = await post(itBody());
        expect(res.status).toBe(201);
        await vi.waitFor(() => expect(alerts()).toHaveLength(1));
        const arg = sendEmail.mock.calls[0][0];
        expect(arg.to).toEqual(["info@mittalcollections.com"]);
        expect(arg.bcc).toEqual([]);
      });
    });

    it("IT_ENQUIRY_NOTIFY_TO overrides the default and accepts a comma-separated list", async () => {
      await withEnv({ IT_ENQUIRY_NOTIFY_TO: "first@example.test, second@example.test" }, async () => {
        await post(itBody());
        await vi.waitFor(() => expect(alerts()).toHaveLength(1));
        const arg = sendEmail.mock.calls[0][0];
        expect(arg.to).toEqual(["first@example.test", "second@example.test"]);
        expect(arg.bcc).toEqual(["owner-bcc@example.test"]);
      });
    });
  });

  describe("requestId storage is safe for the sparse unique index", () => {
    it("messages saved without a requestId have no requestId field at all (not null)", async () => {
      await post(itBody());
      await post(itBody({ requestId: "not-a-uuid" }));
      await post(itBody({ subject: "Order query", message: "Where is my order?" }));
      const raw = await ContactMessage.collection.find({}).toArray();
      expect(raw).toHaveLength(3);
      for (const doc of raw) expect("requestId" in doc, "an explicit null would collide in a unique index").toBe(false);
    });

    it("the requestId index is declared unique AND sparse", () => {
      const entry = ContactMessage.schema.indexes().find(([fields]) => Object.keys(fields).includes("requestId"));
      expect(entry, "requestId index exists").toBeTruthy();
      expect(entry[1]).toMatchObject({ unique: true, sparse: true });
    });
  });

  it("the sender code contains no credentials or personal addresses", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync(new URL("../utils/itEnquiryNotification.js", import.meta.url), "utf8");
    expect(src).not.toMatch(/gmail\.com|api-key|BREVO_API_KEY|password/i);
    expect(src).toContain("IT_ENQUIRY_NOTIFY_BCC");
  });
});

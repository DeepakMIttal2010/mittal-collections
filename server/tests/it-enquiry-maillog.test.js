import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// End-to-end through the REAL mailer and the REAL Mail Log (only the HTTP call to Brevo is stubbed):
// the new mail type is accepted by the Mail Log, one record is written per recipient, the body is
// never stored, and a failed send is recorded as failed while still rejecting to the caller.
import "./setup.js";
import MailLog from "../models/MailLog.js";
import { sendItEnquiryNotification } from "../utils/itEnquiryNotification.js";

const doc = {
  _id: "6b290a94467c53c322710297",
  name: "Test Person",
  email: "test.person@example.test",
  mobile: "+1 555 123 4567",
  message: "Country: Canada\nBusiness: Test Co\nService: Business Website Development\nBudget: -\n\nSECRET-BODY-TEXT we need a website",
  createdAt: new Date(),
};

let saved;
beforeEach(() => {
  saved = { bcc: process.env.IT_ENQUIRY_NOTIFY_BCC, to: process.env.IT_ENQUIRY_NOTIFY_TO, admins: process.env.ADMIN_NOTIFICATION_EMAIL };
  process.env.IT_ENQUIRY_NOTIFY_BCC = "owner-bcc@example.test";
  delete process.env.IT_ENQUIRY_NOTIFY_TO;
  process.env.ADMIN_NOTIFICATION_EMAIL = "info@mittalcollections.com";
});
afterEach(() => {
  for (const [k, v] of [["IT_ENQUIRY_NOTIFY_BCC", saved.bcc], ["IT_ENQUIRY_NOTIFY_TO", saved.to], ["ADMIN_NOTIFICATION_EMAIL", saved.admins]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const logs = async (count) => {
  let docs = [];
  await vi.waitFor(async () => {
    docs = await MailLog.find({ type: "admin_it_enquiry" }).lean();
    expect(docs).toHaveLength(count);
  });
  return docs;
};

describe("IT enquiry notification and the Mail Log", () => {
  it("a successful send leaves one admin_it_enquiry record per recipient (to + bcc), never the body", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ messageId: "<m1@example.test>" }), text: async () => "{}" }));
    vi.stubGlobal("fetch", fetchMock);

    await sendItEnquiryNotification(doc);

    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.to).toEqual([{ email: "info@mittalcollections.com" }]);
    expect(sent.bcc).toEqual([{ email: "owner-bcc@example.test" }]);
    expect(sent.subject).toBe("New IT Services Enquiry – Business Website Development");
    expect(sent.htmlContent).toContain("SECRET-BODY-TEXT");
    expect(sent.textContent).toContain("SECRET-BODY-TEXT"); // plain-text part is actually sent to Brevo

    const records = await logs(2);
    expect(records.map((r) => r.role).sort()).toEqual(["bcc", "to"]);
    expect(records.every((r) => r.type === "admin_it_enquiry" && r.status === "accepted")).toBe(true);
    expect(JSON.stringify(records)).not.toContain("SECRET-BODY-TEXT");
    expect(JSON.stringify(records)).not.toContain("we need a website");
  });

  it("a failed send is recorded as failed and still rejects (so the controller can log it safely)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, text: async () => "unauthorised" })));

    await expect(sendItEnquiryNotification(doc)).rejects.toThrow();

    const records = await logs(2);
    expect(records.every((r) => r.status === "failed")).toBe(true);
    expect(JSON.stringify(records)).not.toContain("SECRET-BODY-TEXT");
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// The one-confirmation-a-day rule, end to end through the REAL mailer and the REAL Mail Log.
// Only the HTTP call to Brevo is stubbed: no real email is ever sent.
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
});

import "./setup.js";
import app from "../app.js";
import ContactMessage from "../models/ContactMessage.js";
import MailLog from "../models/MailLog.js";
import { SKIP_REASON_TEXT, SKIP_REASON_FILTER_LABELS, MAIL_TYPE_LABELS } from "../../client/src/utils/mailLogLabels.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
const TYPE = "it_enquiry_confirmation";
const HOUR = 3600 * 1000;

let n = 0;
let who; // a new address for every test
let brevoFails; // (recipient) => boolean
const enquiry = (over = {}) => ({ name: "Test Person", email: who, mobile: "+1 555 123 4567", subject: "IT Services Enquiry", message: "Country: India\nBusiness: B\nService: SEO\nBudget: -\n\nDetails", ...over });
const post = async (over) => expect((await request(app).post("/api/contact").set("User-Agent", UA).send(enquiry(over))).status).toBe(201);
const rows = (status, recipient = who) => MailLog.find({ type: TYPE, recipient, status }).lean();
const waitRows = (status, count, recipient) => vi.waitFor(async () => expect(await rows(status, recipient)).toHaveLength(count), { timeout: 4000 });
const oldRow = (status, ageMs, over = {}) => MailLog.collection.insertOne({ sendId: `old-${n}-${status}`, recipient: who, role: "to", audience: "customer", type: TYPE, status, createdAt: new Date(Date.now() - ageMs), ...over });
const oldEnquiry = (ageMs) => ContactMessage.collection.insertOne({ ...enquiry(), createdAt: new Date(Date.now() - ageMs) });

beforeEach(() => {
  who = `person${(n += 1)}@example.test`;
  brevoFails = () => false;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (_url, { body }) =>
    brevoFails(JSON.parse(body).to[0].email)
      ? { ok: false, status: 500, text: async () => "down" }
      : { ok: true, status: 201, json: async () => ({ messageId: `<${Math.random()}@example.test>` }) },
  ));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("IT confirmation: at most one accepted email per address in 24 hours", () => {
  it("two enquiries from one address: the first is confirmed, the second is skipped and shown with its reason", async () => {
    await post();
    await waitRows("accepted", 1);
    await post();
    await waitRows("skipped", 1);
    expect((await rows("skipped"))[0].reasonCode).toBe("RECENT_CONFIRMATION");
    expect(await rows("accepted")).toHaveLength(1);
  });

  it("an earlier enquiry that got no confirmation does not block this one", async () => {
    await oldEnquiry(16 * 60 * 1000);
    await post();
    await waitRows("accepted", 1);
    expect(await rows("skipped")).toHaveLength(0);
  });

  it("a confirmation accepted in the last 24 hours blocks the next, and the skip is recorded with its reason", async () => {
    await oldRow("accepted", 23 * HOUR);
    await post({ email: who.toUpperCase() });
    await waitRows("skipped", 1);
    const [row] = await rows("skipped");
    expect(row).toMatchObject({ reasonCode: "RECENT_CONFIRMATION", audience: "customer", role: "to", messageId: null });
    expect(await rows("accepted")).toHaveLength(1); // the old one only
    expect(await MailLog.countDocuments({ type: "admin_it_enquiry", status: "accepted" })).toBeGreaterThan(0); // the business still hears about it
  });

  it("an older, failed or skipped record, or another email type, does not block", async () => {
    await oldRow("accepted", 25 * HOUR);
    await oldRow("failed", HOUR);
    await oldRow("skipped", HOUR, { reasonCode: "RECENT_CONFIRMATION" });
    await oldRow("accepted", HOUR, { sendId: `ac-${n}`, type: "ac_enquiry_confirmation" });
    await post();
    await waitRows("accepted", 2);
  });

  it("after a failed attempt the next enquiry tries again", async () => {
    brevoFails = (to) => to === who;
    await post();
    await waitRows("failed", 1);
    brevoFails = () => false;
    await post();
    await waitRows("accepted", 1);
  });

  it("a burst of enquiries for one address sends one email and records the rest as skipped", async () => {
    await Promise.all(Array.from({ length: 5 }, () => post()));
    await waitRows("skipped", 4);
    expect(await rows("accepted")).toHaveLength(1);
  });

  it("two different addresses each get their own", async () => {
    const other = `other-${who}`;
    await post();
    await post({ email: other });
    await waitRows("accepted", 1);
    await waitRows("accepted", 1, other);
  });

  it("the admin screen has words for the reason and the email type", () => {
    for (const map of [SKIP_REASON_TEXT, SKIP_REASON_FILTER_LABELS]) expect(map.RECENT_CONFIRMATION).toBeTruthy();
    expect(MAIL_TYPE_LABELS[TYPE]).toBeTruthy();
  });
});

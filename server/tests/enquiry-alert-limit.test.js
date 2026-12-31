import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// Hourly limit of the IT and Accounting alert emails to the business, end to end through the REAL mailer and
// the REAL Mail Log. Only the HTTP call to Brevo is stubbed: no real email is ever sent.
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true"; // the per-IP limits have their own tests (contact-ratelimit.test.js)
});

import "./setup.js";
import app from "../app.js";
import ContactMessage from "../models/ContactMessage.js";
import EnquiryAlertRate from "../models/EnquiryAlertRate.js";
import MailLog from "../models/MailLog.js";
import { MAX_ALERTS_PER_HOUR, sendLimitedAlert } from "../utils/enquiryAlertLimit.js";
import { SKIP_REASON_TEXT } from "../../client/src/utils/mailLogLabels.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
const MINUTE = 60 * 1000;
let START = Date.UTC(2027, 5, 1, 10, 50); // ten minutes before a clock hour
const IT = { subject: "IT Services Enquiry", alert: "admin_it_enquiry", confirmation: "it_enquiry_confirmation" };
const AC = { subject: "Accounting Services Enquiry", alert: "admin_ac_enquiry", confirmation: "ac_enquiry_confirmation" };
const ALERTS = [IT.alert, AC.alert];
const BUSINESS = "business@example.test";

let brevo; // (recipient) => "ok" | "down"
let toBusiness; // alerts Brevo was asked to send
let errSpy;
let infoSpy;
let next = 0;
const post = (service, { ip = "203.0.113.1", ...over } = {}) => {
  next += 1;
  return request(app).post("/api/contact").set("User-Agent", UA).set("X-Forwarded-For", `${ip}, 198.51.100.1`)
    .send({ name: "Test Person", email: `c${next}@example.test`, mobile: "+1 555 123 4567", subject: service.subject, message: "Details", ...over });
};
const rows = (filter = {}) => MailLog.find({ type: { $in: ALERTS }, ...filter }).lean();
const waitRows = (filter, count) => vi.waitFor(async () => expect(await rows(filter)).toHaveLength(count), { timeout: 8000 });
const held = { status: "skipped", reasonCode: "HOURLY_LIMIT" };
const settle = () => new Promise((r) => setTimeout(r, 150));
const fill = async (count, service = IT) => {
  await Promise.all(Array.from({ length: count }, () => post(service)));
  await waitRows({ status: "accepted" }, count);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // Each test runs two days after the one before: the confirmation limit keeps a list in memory.
  START += 48 * 60 * MINUTE;
  vi.setSystemTime(START);
  for (const name of ["IT", "AC"]) {
    vi.stubEnv(`${name}_ENQUIRY_NOTIFY_TO`, BUSINESS);
    vi.stubEnv(`${name}_ENQUIRY_NOTIFY_BCC`, "");
  }
  brevo = () => "ok";
  toBusiness = 0;
  infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (_url, { body }) => {
    const to = JSON.parse(body).to[0].email;
    if (to === BUSINESS) toBusiness += 1;
    return brevo(to) === "ok"
      ? { ok: true, status: 201, json: async () => ({ messageId: `<${Math.random()}@example.test>` }) }
      : { ok: false, status: 500, text: async () => "down" };
  }));
});
afterEach(async () => {
  await settle(); // let the last log rows be written before the database is cleared
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("IT and Accounting alerts together: at most 20 an hour", () => {
  it("the 21st is held back for either service; every enquiry is saved and answered the same way", async () => {
    expect(MAX_ALERTS_PER_HOUR).toBe(20);
    await fill(10, IT);
    await Promise.all(Array.from({ length: 10 }, () => post(AC)));
    await waitRows({ status: "accepted" }, 20);
    const late = await Promise.all([post(IT), post(AC)]);
    await waitRows(held, 2);
    expect(toBusiness).toBe(20);
    for (const res of late) {
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ success: true, message: "Message sent successfully" });
    }
    expect(await ContactMessage.countDocuments({})).toBe(22);
  });

  it("40 at the same moment from 40 networks: exactly 20 alerts, 20 shown as held back, 40 saved", async () => {
    const all = await Promise.all(Array.from({ length: 40 }, (_, i) => post(i % 2 ? IT : AC, { ip: `203.0.113.${i + 10}` })));
    expect(all.every((res) => res.status === 201)).toBe(true);
    await waitRows(held, 20);
    await waitRows({ status: "accepted" }, 20);
    expect(toBusiness).toBe(20);
    expect(await ContactMessage.countDocuments({})).toBe(40);
  });

  it("a held-back alert is in the Email Log as an admin email with its reason, and without the enquiry text", async () => {
    await fill(20);
    await post(AC, { name: "Private Name", message: "Private words" });
    await waitRows(held, 1);
    const [row] = await rows(held);
    expect(row).toMatchObject({ type: AC.alert, audience: "admin", recipient: BUSINESS, role: "to", messageId: null, subject: "" });
    expect(JSON.stringify(row)).not.toContain("Private");
    expect(SKIP_REASON_TEXT.HOURLY_LIMIT).toBe("Hourly limit for enquiry emails reached");
    await vi.waitFor(() => expect(infoSpy).toHaveBeenCalledWith("Accounting enquiry notification skipped", expect.anything()));
  });

  it("counts the last 60 minutes, not the clock hour: a new clock hour does not give 20 more", async () => {
    await fill(20);
    vi.setSystemTime(START + 15 * MINUTE); // 11:05, the next clock hour
    await post(IT);
    await waitRows(held, 1);
    expect(toBusiness).toBe(20);
    vi.setSystemTime(START + 61 * MINUTE);
    await post(AC);
    await waitRows({ status: "accepted" }, 21);
  });

  it("held-back alerts do not lengthen the wait", async () => {
    await fill(20);
    vi.setSystemTime(START + 50 * MINUTE);
    await Promise.all(Array.from({ length: 5 }, () => post(IT)));
    await waitRows(held, 5);
    vi.setSystemTime(START + 61 * MINUTE);
    await Promise.all(Array.from({ length: 20 }, () => post(AC)));
    await waitRows({ status: "accepted" }, 40);
    expect(toBusiness).toBe(40);
  });

  it("a restart or a second server process shares the same count", async () => {
    await fill(20);
    vi.resetModules(); // a fresh copy of the limiter, with nothing in memory
    vi.doMock("../models/EnquiryAlertRate.js", () => ({ default: EnquiryAlertRate }));
    const other = await import("../utils/enquiryAlertLimit.js");
    expect(other.sendLimitedAlert).not.toBe(sendLimitedAlert);
    const send = vi.fn();
    expect(await other.sendLimitedAlert({ enquiry: { _id: "6b0000000000000000000001" }, type: IT.alert, to: [BUSINESS], send })).toBe(false);
    expect(send).not.toHaveBeenCalled();
    vi.doUnmock("../models/EnquiryAlertRate.js");
  });

  it("an alert that Brevo refuses gives its place back", async () => {
    await fill(19);
    brevo = (to) => (to === BUSINESS ? "down" : "ok");
    for (const n of [1, 2, 3]) {
      await post(IT);
      await waitRows({ status: "failed" }, n);
    }
    await vi.waitFor(async () => expect((await EnquiryAlertRate.findOne({}).lean()).sent).toHaveLength(19));
    brevo = () => "ok";
    await post(AC);
    await waitRows({ status: "accepted" }, 20);
    await post(AC);
    await waitRows(held, 1);
  });

  it("the stored counter never grows beyond 20 and holds no personal data", async () => {
    await Promise.all(Array.from({ length: 30 }, () => post(IT)));
    await waitRows(held, 10);
    const docs = await EnquiryAlertRate.find({}).lean();
    expect(docs).toHaveLength(1);
    expect(docs[0].sent).toHaveLength(20);
    expect(Object.keys(docs[0]).sort()).toEqual(["_id", "sent"]);
    expect(Object.keys(docs[0].sent[0]).sort()).toEqual(["at", "enquiry"]);
  });
});

describe("what the limit must not change", () => {
  it("customer confirmations keep their own limit: 20 used-up alerts do not stop a confirmation", async () => {
    await EnquiryAlertRate.create({ _id: "enquiry-alerts", sent: Array.from({ length: 20 }, (_, i) => ({ enquiry: `old${i}`, at: new Date(START - MINUTE) })) });
    await post(IT, { email: "customer@example.test" });
    await waitRows(held, 1);
    await vi.waitFor(async () => expect(await MailLog.exists({ type: IT.confirmation, recipient: "customer@example.test", status: "accepted" })).toBeTruthy());
    expect(toBusiness).toBe(0);
  });

  it("the ordinary contact form sends no alert and does not use the limit", async () => {
    expect((await post({ subject: "Order question" })).status).toBe(201);
    await settle();
    expect(toBusiness).toBe(0);
    expect(await EnquiryAlertRate.countDocuments({})).toBe(0);
  });

  it("if the counter itself fails, the alert is still sent and the error names no customer", async () => {
    vi.spyOn(EnquiryAlertRate, "findOneAndUpdate").mockImplementation(() => {
      throw Object.assign(new Error("cannot reach secret-host"), { name: "MongoNetworkError" });
    });
    await post(IT);
    await waitRows({ status: "accepted" }, 1);
    expect(errSpy).toHaveBeenCalledWith("Enquiry alert limit not checked", { error: "MongoNetworkError", code: null });
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("secret-host");
  });
});

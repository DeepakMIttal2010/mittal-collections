import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// Limits of the IT and Accounting confirmation emails, end to end through the REAL mailer and the REAL Mail
// Log. Only the HTTP call to Brevo is stubbed: no real email is ever sent.
// The IT 24-hour rule also has its own older file: it-enquiry-confirmation-limit.test.js.
vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
});

import "./setup.js";
import app from "../app.js";
import ContactMessage from "../models/ContactMessage.js";
import MailLog from "../models/MailLog.js";
import { CONFIRMATION_TYPES, MAX_CONFIRMATIONS_PER_HOUR } from "../utils/enquiryConfirmationLimit.js";
import { MAIL_SKIP_REASONS } from "../utils/mailTypes.js";
import { MAIL_TYPE_LABELS, SKIP_REASON_FILTER_LABELS, SKIP_REASON_TEXT } from "../../client/src/utils/mailLogLabels.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
const HOUR = 3600 * 1000;
const [IT, AC] = CONFIRMATION_TYPES;
const SUBJECT = { [IT]: "IT Services Enquiry", [AC]: "Accounting Services Enquiry" };
const ALERT = { [IT]: "admin_it_enquiry", [AC]: "admin_ac_enquiry" };

let day = 0;
let brevo; // (recipient) => "ok" | "down"
let calls; // recipients Brevo was asked to send to
let errSpy;
const post = (type, email) =>
  request(app).post("/api/contact").set("User-Agent", UA)
    .send({ name: "Test Person", email, mobile: "+1 555 123 4567", subject: SUBJECT[type], message: "Details" })
    .then((res) => expect(res.status).toBe(201));
const rows = (filter) => MailLog.find({ type: { $in: CONFIRMATION_TYPES }, ...filter }).lean();
const waitRows = (filter, count) => vi.waitFor(async () => expect(await rows(filter)).toHaveLength(count), { timeout: 6000 });
const settle = () => new Promise((r) => setTimeout(r, 120));
const oldRows = (count, ageMs, over = {}) =>
  MailLog.collection.insertMany(Array.from({ length: count }, (_, i) => ({
    sendId: `old-${ageMs}-${i}`, recipient: `old${i}-${ageMs}@example.test`, role: "to", audience: "customer",
    type: i % 2 ? AC : IT, status: "accepted", createdAt: new Date(Date.now() - ageMs), ...over,
  })));

beforeEach(() => {
  // Each test runs two days after the one before, so the list the server keeps in memory starts empty.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2027, 0, 1) + (day += 2) * 24 * HOUR);
  brevo = () => "ok";
  calls = [];
  vi.spyOn(console, "info").mockImplementation(() => {});
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (_url, { body }) => {
    const to = JSON.parse(body).to[0].email;
    calls.push(to);
    return brevo(to) === "ok"
      ? { ok: true, status: 201, json: async () => ({ messageId: `<${Math.random()}@example.test>` }) }
      : { ok: false, status: 500, text: async () => "down" };
  }));
});
afterEach(async () => {
  await settle(); // let the last log rows be written before the database is cleared
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([["IT Services", IT], ["Accounting Services", AC]])("%s: one accepted confirmation per address in 24 hours", (_name, type) => {
  const a = `a-${type}@example.test`;

  it("the second enquiry is held back, shown with its reason, and still alerts the business", async () => {
    await post(type, a);
    await waitRows({ recipient: a, status: "accepted" }, 1);
    await post(type, a.toUpperCase());
    await waitRows({ recipient: a, status: "skipped", reasonCode: "RECENT_CONFIRMATION" }, 1);
    expect(calls.filter((to) => to === a)).toHaveLength(1);
    expect(await ContactMessage.countDocuments({ email: a })).toBe(2);
    await vi.waitFor(async () => expect(await MailLog.distinct("sendId", { type: ALERT[type], status: "accepted" })).toHaveLength(2));
  });

  it("23 hours after an accepted one: held back; 25 hours: sent", async () => {
    await oldRows(1, 23 * HOUR, { recipient: a, type });
    await oldRows(1, 25 * HOUR, { recipient: `b-${a}`, type });
    await post(type, a);
    await post(type, `b-${a}`);
    await waitRows({ recipient: a, status: "skipped", reasonCode: "RECENT_CONFIRMATION" }, 1);
    await waitRows({ recipient: `b-${a}`, status: "accepted" }, 2);
  });

  it("an earlier enquiry, a failed or a skipped confirmation does not start the 24 hours", async () => {
    await ContactMessage.collection.insertOne({ name: "T", email: a, subject: SUBJECT[type], message: "x", createdAt: new Date(Date.now() - HOUR) });
    await oldRows(1, HOUR, { recipient: a, type, status: "failed" });
    await oldRows(1, 2 * HOUR, { recipient: a, type, status: "skipped", reasonCode: "HOURLY_LIMIT" });
    brevo = (to) => (to === a ? "down" : "ok");
    await post(type, a);
    await waitRows({ recipient: a, status: "failed" }, 2);
    brevo = () => "ok";
    await post(type, a);
    await waitRows({ recipient: a, status: "accepted" }, 1);
  });

  it("still held back after the first minutes when the log row of the accepted one could not be written", async () => {
    const real = MailLog.insertMany.bind(MailLog);
    const spy = vi.spyOn(MailLog, "insertMany").mockImplementation((docs, options) =>
      docs[0].type === type && docs[0].status === "accepted" ? Promise.reject(new Error("write failed")) : real(docs, options));
    await post(type, a);
    await vi.waitFor(() => expect(calls).toContain(a));
    await settle();
    spy.mockRestore();
    expect(await rows({ recipient: a })).toHaveLength(0);
    vi.setSystemTime(Date.now() + 3 * HOUR);
    await post(type, a);
    await waitRows({ recipient: a, status: "skipped", reasonCode: "RECENT_CONFIRMATION" }, 1);
    expect(calls.filter((to) => to === a)).toHaveLength(1);
  });

  it("five enquiries at the same moment send one", async () => {
    await Promise.all(Array.from({ length: 5 }, () => post(type, a)));
    await waitRows({ recipient: a, status: "skipped" }, 4);
    await waitRows({ recipient: a, status: "accepted" }, 1);
  });
});

describe("both services together: at most 20 confirmations an hour", () => {
  it("the limit is 20; one service does not start the other's 24 hours for an address", async () => {
    expect(MAX_CONFIRMATIONS_PER_HOUR).toBe(20);
    await post(IT, "same@example.test");
    await post(AC, "same@example.test");
    await waitRows({ recipient: "same@example.test", status: "accepted" }, 2);
  });

  it("19 in the last hour: one more goes out, the next is held back for either service; the enquiry and alert are not affected", async () => {
    await oldRows(19, HOUR / 2);
    await post(AC, "twentieth@example.test");
    await waitRows({ recipient: "twentieth@example.test", status: "accepted" }, 1);
    await post(IT, "late-it@example.test");
    await post(AC, "late-ac@example.test");
    await waitRows({ status: "skipped", reasonCode: "HOURLY_LIMIT" }, 2);
    expect(calls.filter((to) => to.startsWith("late-"))).toHaveLength(0);
    expect(await ContactMessage.countDocuments({ email: /^late-/ })).toBe(2);
    for (const type of CONFIRMATION_TYPES) expect(await MailLog.exists({ type: ALERT[type], status: "accepted" })).toBeTruthy();

    // Being held back does not start the 24 hours: an hour later the same address is confirmed.
    vi.setSystemTime(Date.now() + HOUR + 60 * 1000);
    await post(IT, "late-it@example.test");
    await waitRows({ recipient: "late-it@example.test", status: "accepted" }, 1);
  });

  it("older, failed and skipped confirmations and other emails do not use up the limit", async () => {
    await oldRows(30, 61 * 60 * 1000);
    await oldRows(30, 10 * 60 * 1000, { status: "failed" });
    await oldRows(30, 20 * 60 * 1000, { status: "skipped", reasonCode: "HOURLY_LIMIT" });
    await oldRows(30, 30 * 60 * 1000, { type: "order_status" });
    await post(AC, "ok@example.test");
    await waitRows({ recipient: "ok@example.test", status: "accepted" }, 1);
  });

  it("30 different addresses at the same moment: exactly 20 are sent, 10 are shown as held back", async () => {
    const people = Array.from({ length: 30 }, (_, i) => `p${i}@example.test`);
    await Promise.all(people.map((email, i) => post(i % 2 ? IT : AC, email)));
    await waitRows({ status: "skipped", reasonCode: "HOURLY_LIMIT" }, 10);
    await waitRows({ status: "accepted" }, 20);
    expect(calls.filter((to) => people.includes(to))).toHaveLength(20);
    expect(await ContactMessage.countDocuments({})).toBe(30);
  });

  it("a confirmation that is both in the log and in the server's memory counts once", async () => {
    for (let i = 0; i < 12; i += 1) {
      await post(i % 2 ? IT : AC, `one${i}@example.test`);
      await waitRows({ status: "accepted" }, i + 1);
    }
    expect(await rows({ status: "skipped" })).toHaveLength(0);
  });

  it("two emails to one address (possible when two server processes overlap) count as two", async () => {
    await oldRows(18, HOUR / 2);
    await oldRows(1, 10 * 60 * 1000, { recipient: "twice@example.test" });
    await oldRows(1, 11 * 60 * 1000, { recipient: "twice@example.test" });
    await post(AC, "next@example.test");
    await waitRows({ recipient: "next@example.test", status: "skipped", reasonCode: "HOURLY_LIMIT" }, 1);
    expect(calls).not.toContain("next@example.test");
  });

  it("failed sends give their place back", async () => {
    await oldRows(19, HOUR / 2);
    brevo = (to) => (to.startsWith("bad") ? "down" : "ok");
    for (const x of [1, 2, 3]) {
      await post(IT, `bad${x}@example.test`);
      await waitRows({ recipient: `bad${x}@example.test`, status: "failed" }, 1);
    }
    await post(IT, "good@example.test");
    await waitRows({ recipient: "good@example.test", status: "accepted" }, 1);
  });
});

describe("when the Email Log cannot be read", () => {
  it.each(CONFIRMATION_TYPES)("%s: nothing is sent and nothing is recorded as sent; the enquiry and alert are not affected", async (type) => {
    const a = `unread-${type}@example.test`;
    const spy = vi.spyOn(MailLog, "find").mockImplementation(() => {
      throw Object.assign(new Error(`cannot read ${a}`), { name: "MongoNetworkError" });
    });
    await post(type, a);
    await vi.waitFor(() => expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("held back"), { error: "MongoNetworkError", code: null }));
    await settle();
    spy.mockRestore();
    expect(calls).not.toContain(a);
    expect((await rows({ recipient: a })).map((r) => [r.status, r.reasonCode])).toEqual([["skipped", "LOG_UNAVAILABLE"]]);
    expect(await ContactMessage.countDocuments({ email: a })).toBe(1);
    expect(await MailLog.exists({ type: ALERT[type], status: "accepted" })).toBeTruthy();
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain(a);

    // The next enquiry, with the log working again, is confirmed.
    await post(type, a);
    await waitRows({ recipient: a, status: "accepted" }, 1);
  });

  it("the log cannot be written either: still nothing is sent and the enquiry is saved", async () => {
    vi.spyOn(MailLog, "exists").mockImplementation(() => { throw new Error("down"); });
    vi.spyOn(MailLog, "insertMany").mockRejectedValue(new Error("down"));
    await post(AC, "dark@example.test");
    await vi.waitFor(() => expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("held back"), expect.anything()));
    await settle();
    expect(calls).not.toContain("dark@example.test");
    expect(await ContactMessage.countDocuments({ email: "dark@example.test" })).toBe(1);
  });
});

it("the Email Log screen has words for every skip reason and both confirmation types", () => {
  for (const reason of MAIL_SKIP_REASONS) for (const map of [SKIP_REASON_TEXT, SKIP_REASON_FILTER_LABELS]) expect(map[reason], reason).toBeTruthy();
  for (const type of CONFIRMATION_TYPES) expect(MAIL_TYPE_LABELS[type]).toBeTruthy();
});

describe.each([["IT Services", IT, "IT_ENQUIRY_NOTIFY_TO"], ["Accounting Services", AC, "AC_ENQUIRY_NOTIFY_TO"]])("%s: one enquiry, one customer address", (_name, type, notifyEnv) => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([",", ";", ", "])("several addresses joined with %j are refused: nothing saved, nothing sent", async (separator) => {
    const res = await request(app).post("/api/contact").set("User-Agent", UA)
      .send({ name: "Test Person", email: ["x1@example.test", "x2@example.test"].join(separator), mobile: "+1 555 123 4567", subject: SUBJECT[type], message: "Details" });
    expect(res.status).toBe(400);
    await settle();
    expect(calls).toEqual([]);
    expect(await ContactMessage.countDocuments({})).toBe(0);
  });

  it("the business alert still goes to every address in its comma-separated list", async () => {
    vi.stubEnv(notifyEnv, "owner1@example.test, owner2@example.test");
    await post(type, `one-${type}@example.test`);
    await vi.waitFor(async () => expect((await MailLog.distinct("recipient", { type: ALERT[type], role: "to" })).sort()).toEqual(["owner1@example.test", "owner2@example.test"]), { timeout: 6000 });
    await waitRows({ recipient: `one-${type}@example.test`, status: "accepted" }, 1);
  });

  it("control characters around the subject do not stop the enquiry being recognised", async () => {
    const email = `ctl-${type}@example.test`;
    const res = await request(app).post("/api/contact").set("User-Agent", UA)
      .send({ name: "Ravi\r\nBcc: z@example.test", email, mobile: "+1 555 123 4567", subject: `${SUBJECT[type]}\u0000`, message: "Details" });
    expect(res.status).toBe(201);
    await waitRows({ recipient: email, status: "accepted" }, 1);
    expect(await ContactMessage.findOne({ email }).lean()).toMatchObject({ name: "Ravi Bcc: z@example.test", subject: SUBJECT[type] });
  });
});

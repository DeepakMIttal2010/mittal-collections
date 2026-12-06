import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// A1b Mail Log: "skipped" records (owner-approved design 2026-12-06).
// A1 records emails that were attempted. A1b also records, per customer, the
// emails the system deliberately did NOT send, and why:
//   status "skipped" (never "failed": nothing went wrong, nothing was sent)
//   reasonCode  NO_EMAIL | OPTED_OUT | NO_ELIGIBLE_ITEM | CLAIM_UNCONFIRMED
//               | CONCURRENT_CLAIM   (required for skipped, forbidden otherwise)
//   notice      feedback | request | reminder   (which review email; the
//               review emails all have type "review_request")
//   recipient   the customer's address, or null when they have none
// Scope: the daily review-email cron (feedback / request / reminder) and the
// loyalty-expiry email (NO_EMAIL only). Who gets an email does not change.
// One skipped record per order + notice + reason (the cron runs daily, so the
// same order must not log again every day); a different reason, or a later
// send, never overwrites an earlier record. A failed log write must never
// stop the cron or an email, and dry-run writes nothing.
//
// Not covered here: CONCURRENT_CLAIM needs a race between the cron's query and
// its claim and cannot be produced deterministically; FEEDBACK_CLOSED (a
// "feedback_not_open" skip) is unreachable today because the feedback window
// (30 days) is longer than the cron's 24-72 hour window.

const { sendEmail } = vi.hoisted(() => {
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
  return { sendEmail: vi.fn() };
});
vi.mock("../config/mailer.js", () => ({ sendEmail }));

import "./setup-replset.js";
import app from "../app.js";
import MailLog from "../models/MailLog.js";
import User from "../models/User.js";
import Order from "../models/Order.js";
import Review from "../models/Review.js";
import { createUser, createProduct, createOrder } from "./helpers.js";
import { applyLoyaltyPointsChange, expireDueLots } from "../utils/loyaltyPoints.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(Date.now() - ms);
const SETTLE_MS = 400;
const settle = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

beforeEach(() => {
  process.env.ADMIN_NOTIFICATION_EMAIL = "admin-copy@example.invalid";
  process.env.CLIENT_URL = "https://www.mittalcollections.com";
  sendEmail.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const run = (query = "") =>
  request(app).post(`/api/orders/send-review-requests?secret=${process.env.CRON_SECRET}${query}`);

const delivered = async ({ user, products, deliveredMsAgo, overrides = {} }) =>
  createOrder({
    user: user || (await createUser()),
    products: products || [await createProduct()],
    overrides: {
      orderStatus: "Delivered",
      deliveredAt: ago(deliveredMsAgo),
      statusHistory: [{ status: "Delivered", changedAt: ago(deliveredMsAgo) }],
      ...overrides,
    },
  });

// The user schema requires an email, so a customer with none is made by
// removing it directly (e.g. an account created before email was required).
const removeEmail = (user) => User.collection.updateOne({ _id: user._id }, { $unset: { email: "" } });

const skippedFor = (order, filter = {}) => MailLog.find({ order: order._id, status: "skipped", ...filter }).lean();
const waitForSkipped = (order, count, filter = {}) =>
  vi.waitFor(
    async () => {
      const docs = await skippedFor(order, filter);
      expect(docs).toHaveLength(count);
      return docs;
    },
    { timeout: 4000, interval: 50 },
  );

const baseRecord = (over = {}) => ({
  sendId: `test-${new mongoose.Types.ObjectId()}`,
  recipient: "someone@example.com",
  role: "to",
  audience: "customer",
  type: "review_request",
  ...over,
});

describe("A1b: skipped records in the MailLog model", () => {
  it("1. a skipped record is valid with a reasonCode and no recipient address", async () => {
    const doc = await MailLog.create(baseRecord({ recipient: null, status: "skipped", reasonCode: "NO_EMAIL", notice: "request" }));
    const saved = await MailLog.findById(doc._id).lean();
    expect(saved.status).toBe("skipped");
    expect(saved.reasonCode).toBe("NO_EMAIL");
    expect(saved.recipient).toBeNull();
    expect(saved.createdAt).toBeInstanceOf(Date);
  });

  it("2. a skipped record without a reasonCode is rejected", async () => {
    await expect(MailLog.create(baseRecord({ status: "skipped" }))).rejects.toThrow();
  });

  it("3. an unknown reasonCode is rejected", async () => {
    await expect(MailLog.create(baseRecord({ status: "skipped", reasonCode: "BECAUSE" }))).rejects.toThrow();
  });

  it("4. accepted and failed records cannot carry a reasonCode, and a record without a recipient must be skipped", async () => {
    await expect(MailLog.create(baseRecord({ status: "accepted", reasonCode: "OPTED_OUT" }))).rejects.toThrow();
    await expect(MailLog.create(baseRecord({ status: "failed", reasonCode: "OPTED_OUT" }))).rejects.toThrow();
    await expect(MailLog.create(baseRecord({ status: "accepted", recipient: null }))).rejects.toThrow();
  });
});

describe("A1b: review-email cron records why an email was not sent", () => {
  it("5. an opted-out customer: OPTED_OUT for each of the three emails, with customer, order and address", async () => {
    const user = await createUser({ reminderEmailsOptOut: true });
    const feedback = await delivered({ user, deliveredMsAgo: 30 * HOUR });
    const request_ = await delivered({ user, deliveredMsAgo: 9 * DAY });
    const reminder = await delivered({ user, deliveredMsAgo: 15 * DAY, overrides: { reviewRequestSent: true } });

    await run();

    for (const [order, notice] of [[feedback, "feedback"], [request_, "request"], [reminder, "reminder"]]) {
      const [doc] = await waitForSkipped(order, 1);
      expect(doc).toMatchObject({ status: "skipped", reasonCode: "OPTED_OUT", type: "review_request", notice });
      expect(String(doc.user)).toBe(String(user._id));
      expect(doc.recipient).toBe(user.email.toLowerCase());
      expect(doc.failureReason ?? null).toBeNull();
    }
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("6. a customer with no email address: NO_EMAIL, recipient null, customer and order still saved", async () => {
    const user = await createUser();
    const order = await delivered({ user, deliveredMsAgo: 9 * DAY });
    await removeEmail(user);

    await run();

    const [doc] = await waitForSkipped(order, 1);
    expect(doc).toMatchObject({ status: "skipped", reasonCode: "NO_EMAIL", type: "review_request", notice: "request" });
    expect(doc.recipient).toBeNull();
    expect(String(doc.user)).toBe(String(user._id));
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("7. nothing left to review: NO_ELIGIBLE_ITEM", async () => {
    const user = await createUser();
    const product = await createProduct();
    const order = await delivered({ user, products: [product], deliveredMsAgo: 9 * DAY });
    await Review.create({ product: product._id, user: user._id, rating: 5, content: "Good" });

    await run();

    const [doc] = await waitForSkipped(order, 1);
    expect(doc).toMatchObject({ status: "skipped", reasonCode: "NO_ELIGIBLE_ITEM", notice: "request" });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("8. an earlier attempt that was never confirmed: CLAIM_UNCONFIRMED, recorded as skipped, not failed", async () => {
    const user = await createUser();
    const order = await delivered({
      user,
      deliveredMsAgo: 30 * HOUR,
      overrides: { reviewNotices: { feedback: { claimedAt: ago(2 * HOUR), attempts: 1 } } },
    });

    await run();

    const [doc] = await waitForSkipped(order, 1);
    expect(doc).toMatchObject({ status: "skipped", reasonCode: "CLAIM_UNCONFIRMED", notice: "feedback" });
    expect(await MailLog.countDocuments({ order: order._id, status: "failed" })).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("9. the cron runs again the next day: still one record per order + notice + reason", async () => {
    const user = await createUser({ reminderEmailsOptOut: true });
    const order = await delivered({ user, deliveredMsAgo: 9 * DAY });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await run();
    await waitForSkipped(order, 1);
    await run();
    await run();
    await settle();

    expect(await skippedFor(order)).toHaveLength(1);
    // A repeat is expected and normal: it must not be reported as a failed write.
    expect(logged.mock.calls.some(([first]) => first === "MAIL_LOG_WRITE_FAILED")).toBe(false);
  });

  it("10. feedback and request skips on one order are separate records", async () => {
    const user = await createUser({ reminderEmailsOptOut: true });
    // Both emails are candidates for this order only while it is in both windows,
    // so use two orders of one customer and check each keeps its own notice.
    const a = await delivered({ user, deliveredMsAgo: 30 * HOUR });
    const b = await delivered({ user, deliveredMsAgo: 9 * DAY });

    await run();

    expect((await waitForSkipped(a, 1))[0].notice).toBe("feedback");
    expect((await waitForSkipped(b, 1))[0].notice).toBe("request");
  });

  it("11. a different reason later (same customer address) adds a second record and keeps the first", async () => {
    const user = await createUser({ reminderEmailsOptOut: true });
    const order = await delivered({ user, deliveredMsAgo: 9 * DAY });

    await run();
    await waitForSkipped(order, 1);
    // The customer opts back in, but an earlier attempt for this order was
    // claimed and never confirmed: same order, same notice, same address,
    // a different reason.
    await User.updateOne({ _id: user._id }, { $set: { reminderEmailsOptOut: false } });
    await Order.updateOne({ _id: order._id }, { $set: { "reviewNotices.request.claimedAt": ago(2 * HOUR), "reviewNotices.request.attempts": 1 } });
    await run();

    const docs = await waitForSkipped(order, 2);
    expect(docs.map((d) => d.reasonCode).sort()).toEqual(["CLAIM_UNCONFIRMED", "OPTED_OUT"]);
    expect(docs.every((d) => d.notice === "request" && d.recipient === user.email.toLowerCase())).toBe(true);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("12. skipped once, then the email is sent later: the earlier skipped record stays", async () => {
    const user = await createUser({ reminderEmailsOptOut: true });
    const order = await delivered({ user, deliveredMsAgo: 9 * DAY });

    await run();
    await waitForSkipped(order, 1);
    expect(sendEmail).not.toHaveBeenCalled();

    await User.updateOne({ _id: user._id }, { $set: { reminderEmailsOptOut: false } });
    await run();

    expect(sendEmail.mock.calls.filter(([mail]) => mail.to === user.email)).toHaveLength(1);
    expect(await skippedFor(order)).toHaveLength(1);
  });

  it("13. a sent email leaves no skipped record", async () => {
    const user = await createUser();
    const order = await delivered({ user, deliveredMsAgo: 9 * DAY });

    await run();
    await settle();

    expect(sendEmail.mock.calls.filter(([mail]) => mail.to === user.email)).toHaveLength(1);
    expect(await skippedFor(order)).toHaveLength(0);
  });

  it("14. a dry run writes no record at all", async () => {
    const opted = await createUser({ reminderEmailsOptOut: true });
    const noMail = await createUser();
    const a = await delivered({ user: opted, deliveredMsAgo: 9 * DAY });
    const b = await delivered({ user: noMail, deliveredMsAgo: 9 * DAY });
    await removeEmail(noMail);

    const res = await run("&dryRun=1");
    await settle();

    expect(res.status).toBe(200);
    expect(await MailLog.countDocuments({ order: { $in: [a._id, b._id] } })).toBe(0);
  });

  it("15. if saving the record fails, the cron still sends the other customer's email and logs no address", async () => {
    for (const method of ["insertMany", "create", "updateOne", "bulkWrite", "findOneAndUpdate", "replaceOne"]) {
      vi.spyOn(MailLog, method).mockRejectedValue(new Error("database down for ghost@example.com"));
    }
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    const opted = await createUser({ reminderEmailsOptOut: true });
    const fine = await createUser();
    await delivered({ user: opted, deliveredMsAgo: 9 * DAY });
    await delivered({ user: fine, deliveredMsAgo: 9 * DAY });

    const res = await run();
    await settle();

    expect(res.status).toBe(200);
    expect(sendEmail.mock.calls.filter(([mail]) => mail.to === fine.email)).toHaveLength(1);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/ghost@example\.com|@example\./);
    // The failure is reported (without personal data) and never reaches the caller.
    expect(logged.mock.calls.some(([first]) => first === "MAIL_LOG_WRITE_FAILED")).toBe(true);
    expect(unhandled).toEqual([]);
    process.off("unhandledRejection", onUnhandled);
  });
});

describe("A1b: one order, two different review emails", () => {
  it("18. the same order skipped for feedback one day and for the review request days later: two records", async () => {
    const user = await createUser({ reminderEmailsOptOut: true });
    const order = await delivered({ user, deliveredMsAgo: 30 * HOUR });

    await run();
    await waitForSkipped(order, 1);
    // Days later the same order is in the review-request window.
    await Order.updateOne({ _id: order._id }, { $set: { deliveredAt: ago(9 * DAY) } });
    await run();

    const docs = await waitForSkipped(order, 2);
    expect(docs.map((d) => d.notice).sort()).toEqual(["feedback", "request"]);
    expect(docs.every((d) => d.reasonCode === "OPTED_OUT" && d.recipient === user.email.toLowerCase())).toBe(true);
  });
});

describe("A1b: loyalty-expiry email with no address", () => {
  const grant = (user, points, creditedAt) =>
    applyLoyaltyPointsChange({
      userId: user._id,
      type: "admin_adjustment",
      source: "admin",
      points,
      key: `a1b-grant:${user._id}:${points}:${creditedAt.getTime()}:${Math.random()}`,
      description: "test grant",
      now: creditedAt,
    });

  it("16. points expire for a customer with no email: a NO_EMAIL skipped record for loyalty_expiry, no email sent", async () => {
    const user = await createUser();
    const { lot } = await grant(user, 80, new Date(Date.now() - 400 * DAY));
    await removeEmail(user);

    await expireDueLots({ now: new Date(lot.expiresAt.getTime() + 1000) });

    const docs = await vi.waitFor(
      async () => {
        const found = await MailLog.find({ user: user._id, status: "skipped" }).lean();
        expect(found).toHaveLength(1);
        return found;
      },
      { timeout: 4000, interval: 50 },
    );
    expect(docs[0]).toMatchObject({ reasonCode: "NO_EMAIL", type: "loyalty_expiry", recipient: null });
    expect(docs[0].order ?? null).toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("17. points expire for a customer with an email: the email is sent and no skipped record is made", async () => {
    const user = await createUser();
    const { lot } = await grant(user, 80, new Date(Date.now() - 400 * DAY));

    await expireDueLots({ now: new Date(lot.expiresAt.getTime() + 1000) });
    await settle();

    expect(sendEmail.mock.calls.filter(([mail]) => mail.to === user.email)).toHaveLength(1);
    expect(await MailLog.countDocuments({ user: user._id, status: "skipped" })).toBe(0);
  });
});

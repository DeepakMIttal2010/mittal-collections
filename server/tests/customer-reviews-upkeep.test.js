import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import request from "supertest";

import "./setup.js";
import app from "../app.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import ContactMessage from "../models/ContactMessage.js";
import CustomerReview from "../models/CustomerReview.js";
import Role from "../models/Role.js";
import { cleanUpCustomerReviews } from "../utils/customerReviewCleanup.js";
import { istDateString, istDaysAgoString, istTodayString } from "../utils/istDate.js";
import { createUser, signToken } from "./helpers.js";

// Customer Reviews, Phase 2A: removal at the customer's request, the bell,
// and automatic deletion. Submissions stay closed here; records are made
// directly in the test database.

const URL = "/api/customer-reviews";
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2028-06-15T06:00:00.000Z");
const ago = (days, from = NOW) => new Date(from.getTime() - days * DAY);

const make = async (over = {}) => {
  const { createdAt = new Date(), ...rest } = over;
  const [doc] = await CustomerReview.create(
    [
      {
        reviewNo: `CR-${crypto.randomUUID()}`,
        requestId: crypto.randomUUID(),
        type: "service",
        rating: 2,
        content: "private words",
        name: "Asha",
        detailsConsentAt: createdAt,
        detailsConsentVersion: "2027-01-v1",
        publishConsent: true,
        createdAt,
        ...rest,
      },
    ],
    { timestamps: false },
  );
  return doc.toObject();
};
const fresh = (r) => CustomerReview.findById(r._id).lean();
const tokenFor = async (over) => signToken(await createUser({ role: "admin", ...over }));
const staff = async (permissions) => {
  const role = await Role.create({ name: `Role ${crypto.randomUUID()}`, permissions });
  return tokenFor({ adminRole: role._id });
};
const call = (token, method, path, b) => request(app)[method](path).set("Authorization", `Bearer ${token}`).send(b);

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "test-cron");
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("removal the customer asked for", () => {
  let token;
  beforeEach(async () => {
    token = await tokenFor();
  });
  const move = (r, status, extra = {}, expectedStatus = r.status) =>
    call(token, "put", `${URL}/${r._id}/status`, { status, expectedStatus, ...extra });
  const remove = (r, requestedOn, expectedStatus) =>
    move(r, "deleted", { reasonCode: "customer_request", requestedOn }, expectedStatus);

  it.each(["pending", "approved", "rejected", "deleted"])("works on a %s review, keeps the date and cannot be undone", async (status) => {
    const r = await make({ status, createdAt: ago(10, new Date()) });
    expect((await remove(r, istDaysAgoString(3))).status).toBe(200);
    const doc = await fresh(r);
    expect(doc.status).toBe("deleted");
    expect(istDateString(doc.removalRequestedAt)).toBe(istDaysAgoString(3));
    expect(doc.history.at(-1)).toMatchObject({ from: status, to: "deleted", reasonCode: "customer_request" });

    expect((await move(r, "pending", {}, "deleted")).status).toBe(409);
    expect((await remove(r, istTodayString(), "deleted")).status).toBe(409);
    expect(await fresh(r)).toEqual(doc);
    const detail = await call(token, "get", `${URL}/admin/${r._id}`);
    expect(detail.body.nextStatuses).toEqual([]);
  });

  it("accepts the day it was sent and today, and refuses any other kind of date", async () => {
    const sent = ago(10, new Date());
    const day = istDateString(sent);
    const r = await make({ createdAt: sent });
    for (const bad of [undefined, "", "yesterday", "2027-02-31", "2027-13-01", istDaysAgoString(-1), istDaysAgoString(11), 5, { $ne: 1 }, [day]]) {
      expect([bad, (await remove(r, bad)).status]).toEqual([bad, 400]);
    }
    expect((await fresh(r)).status).toBe("pending");
    expect((await remove(r, day)).status).toBe(200);
    expect((await remove(await make(), istTodayString())).status).toBe(200);
  });

  it("is only possible as a delete", async () => {
    const r = await make();
    expect((await move(r, "rejected", { reasonCode: "customer_request", requestedOn: istTodayString() })).status).toBe(400);
    expect((await fresh(r)).status).toBe("pending");
  });

  it("a restore sent at the same moment can never leave it restored", async () => {
    for (let i = 0; i < 5; i += 1) {
      const r = await make({ status: "deleted" });
      await Promise.all([remove(r, istTodayString()), move(r, "pending")]);
      const doc = await fresh(r);
      if (doc.status === "pending") expect(doc.removalRequestedAt).toBeNull();
      else expect(doc.removalRequestedAt).not.toBeNull();
    }
  });

  it("other deletes can still be restored, and the 90-day clock starts once and stops on restore", async () => {
    const r = await make();
    await move(r, "rejected", { reasonCode: "spam" });
    const { closedAt } = await fresh(r);
    expect(closedAt).toBeInstanceOf(Date);
    await move(r, "deleted", { reasonCode: "spam" }, "rejected");
    expect((await fresh(r)).closedAt).toEqual(closedAt);
    expect((await move(r, "pending", {}, "deleted")).status).toBe(200);
    expect(await fresh(r)).toMatchObject({ status: "pending", closedAt: null });
  });
});

describe("the bell", () => {
  const bell = async (token) => (await call(token, "get", "/api/admin/notifications")).body;
  const mine = (b) => b.notifications.filter((n) => n.type === "customer-review");
  const message = () => ContactMessage.create({ name: "Ravi", email: "r@example.com", subject: "Hi", message: "Hello" });

  it("tells the owner and permitted staff, without name, words or contact details", async () => {
    const r = await make({ wantsReply: true, mobile: "9876543210", email: "asha@example.com" });
    for (const token of [await tokenFor(), await staff(["customer-reviews"])]) {
      const b = await bell(token);
      expect(b.unseenCustomerReviewsCount).toBe(1);
      expect(b.totalUnread).toBe(1);
      expect(mine(b)).toEqual([
        {
          id: String(r._id),
          type: "customer-review",
          title: "New customer review · 2★",
          subtitle: "Service · Wants a reply",
          createdAt: r.createdAt.toISOString(),
          link: "/admin/customer-reviews",
        },
      ]);
      expect(JSON.stringify(b)).not.toMatch(/Asha|private words|9876543210|asha@/);
    }
  });

  it("shows nothing, not even a count, to other staff, who still get the other alerts", async () => {
    await make();
    await message();
    const b = await bell(await staff(["reviews", "messages"]));
    expect(mine(b)).toEqual([]);
    expect(b).toMatchObject({ unseenCustomerReviewsCount: 0, totalUnread: 1, unreadMessagesCount: 1 });
  });

  it("'Mark all as read' leaves customer reviews alone, whoever presses it", async () => {
    const r = await make();
    for (const token of [await staff(["orders"]), await tokenFor()]) {
      const m = await message();
      expect((await call(token, "put", "/api/admin/notifications/mark-all-read")).status).toBe(200);
      expect((await ContactMessage.findById(m._id).lean()).isRead).toBe(true);
      expect((await fresh(r)).isSeenByAdmin).toBe(false);
    }
  });

  it("'Mark customer reviews as read' changes nothing else, and staff without the permission cannot use it", async () => {
    const [a, b] = [await make(), await make()];
    const m = await message();
    const outsider = await staff(["reviews", "orders"]);
    for (const path of [`/${a._id}/seen`, "/mark-all-read"]) expect((await call(outsider, "put", URL + path)).status).toBe(403);
    expect(await CustomerReview.countDocuments({ isSeenByAdmin: false })).toBe(2);

    const token = await staff(["customer-reviews"]);
    expect((await call(token, "put", `${URL}/${a._id}/seen`)).status).toBe(200);
    expect([(await fresh(a)).isSeenByAdmin, (await fresh(b)).isSeenByAdmin]).toEqual([true, false]);
    expect((await call(token, "put", `${URL}/mark-all-read`)).status).toBe(200);
    expect((await fresh(b)).isSeenByAdmin).toBe(true);
    expect((await ContactMessage.findById(m._id).lean()).isRead).toBe(false);
    expect((await call(token, "put", `${URL}/665f00000000000000000001/seen`)).status).toBe(404);
    expect(await AdminAuditLog.countDocuments({ entity: "customer-reviews" })).toBe(0);
  });

  it("a decision on the review also clears its alert", async () => {
    const r = await make();
    const token = await tokenFor();
    await call(token, "put", `${URL}/${r._id}/status`, { status: "approved", expectedStatus: "pending" });
    expect((await fresh(r)).isSeenByAdmin).toBe(true);
  });
});

describe("automatic cleanup", () => {
  const contact = { mobile: "9876543210", email: "asha@example.com", orderNumber: "MC1" };
  // Limits are 2 days before the promised 365, 90 and 30.
  const MINUTE = 1 / 1440;
  const survives = async (over) => {
    const r = await make(over);
    await cleanUpCustomerReviews({ now: NOW });
    return Boolean(await fresh(r));
  };

  it.each([
    ["pending", {}],
    ["private", { publishConsent: false }],
    ["approved but not published", { status: "approved" }],
  ])("deletes a %s review after 12 months, not before", async (_label, over) => {
    expect(await survives({ ...over, createdAt: ago(363 - MINUTE) })).toBe(true);
    expect(await survives({ ...over, createdAt: ago(363) })).toBe(false);
  });

  it.each(["rejected", "deleted"])("deletes a %s review 90 days after the decision, not before", async (status) => {
    expect(await survives({ status, createdAt: ago(200), closedAt: ago(88 - MINUTE) })).toBe(true);
    expect(await survives({ status, createdAt: ago(200), closedAt: ago(88) })).toBe(false);
    expect(await survives({ status, createdAt: ago(363), closedAt: ago(1) })).toBe(false); // 12 months comes first
  });

  it("deletes 30 days after the customer's request, or sooner if another limit is sooner", async () => {
    const asked = { status: "deleted", createdAt: ago(100) };
    expect(await survives({ ...asked, closedAt: ago(5), removalRequestedAt: ago(28 - MINUTE) })).toBe(true);
    expect(await survives({ ...asked, closedAt: ago(5), removalRequestedAt: ago(28) })).toBe(false);
    expect(await survives({ ...asked, closedAt: ago(88), removalRequestedAt: ago(1) })).toBe(false);
  });

  it("a restored review goes back to its 12-month clock", async () => {
    expect(await survives({ status: "pending", createdAt: ago(200), closedAt: null })).toBe(true);
  });

  it("keeps a published review and its words, but not its old contact details", async () => {
    const published = { status: "approved", publishedAt: ago(300), ...contact };
    const old = await make({ ...published, createdAt: ago(400) });
    const recent = await make({ ...published, createdAt: ago(363 - MINUTE) });
    expect((await cleanUpCustomerReviews({ now: NOW })).contactsCleared).toBe(1);
    const doc = await fresh(old);
    expect(doc).toMatchObject({ content: "private words", rating: 2, name: "Asha", mobile: "", email: "", orderNumber: "" });
    expect(doc.history.at(-1)).toMatchObject({ action: "contact_cleared", byName: "automatic cleanup" });
    expect(await fresh(recent)).toMatchObject(contact);
    // Taken down again: the 90 days apply.
    await CustomerReview.updateOne({ _id: old._id }, { status: "deleted", closedAt: ago(88) });
    await cleanUpCustomerReviews({ now: NOW });
    expect(await fresh(old)).toBeNull();
  });

  it("a dry run predicts the real run exactly and changes nothing; a second run finds nothing", async () => {
    await make({ createdAt: ago(5) });
    await make({ createdAt: ago(400) });
    await make({ status: "rejected", createdAt: ago(400), closedAt: ago(95) });
    await make({ status: "deleted", createdAt: ago(400), closedAt: ago(95), removalRequestedAt: ago(40) });
    await make({ status: "approved", publishedAt: ago(300), createdAt: ago(400), ...contact });
    const before = await CustomerReview.find().sort({ _id: 1 }).lean();
    const dry = await cleanUpCustomerReviews({ dryRun: true, now: NOW });
    expect(await CustomerReview.find().sort({ _id: 1 }).lean()).toEqual(before);
    const real = await cleanUpCustomerReviews({ now: NOW });
    const expected = { deleted: { customerRequest: 1, rejectedOrDeleted: 1, tooOld: 1 }, deletedTotal: 3, contactsCleared: 1 };
    expect(dry).toEqual({ dryRun: true, ...expected });
    expect(real).toEqual({ dryRun: false, ...expected });
    expect(await CustomerReview.countDocuments()).toBe(2);
    expect(await cleanUpCustomerReviews({ now: NOW })).toMatchObject({ deletedTotal: 0, contactsCleared: 0 });
  });

  it("needs the secret, also when the server has none, and an admin login is not enough", async () => {
    await make({ createdAt: ago(400, new Date()) });
    const token = await tokenFor();
    for (const q of ["", "?secret=wrong", "?secret="]) {
      for (const method of ["get", "post"]) expect((await call(token, method, `${URL}/cleanup${q}`)).status).toBe(401);
    }
    vi.stubEnv("CRON_SECRET", "");
    expect((await request(app).get(`${URL}/cleanup?secret=`)).status).toBe(401);
    expect(await CustomerReview.countDocuments()).toBe(1);
  });

  it("runs over GET and POST while the form is closed; any dry-run spelling only counts; numbers only", async () => {
    vi.stubEnv("CUSTOMER_REVIEWS_ENABLED", "false");
    const run = async (q, method = "get") => (await request(app)[method](`${URL}/cleanup?secret=test-cron${q}`)).body;
    await make({ createdAt: ago(400, new Date()), ...contact });
    for (const q of ["&dryRun=1", "&dry_run=true", "&dryrun=", "&dryRun=0&dryRun=1"]) {
      expect(await run(q)).toMatchObject({ dryRun: true, deletedTotal: 1 });
      expect(await CustomerReview.countDocuments()).toBe(1);
    }
    const res = await run("");
    expect(res).toEqual({
      success: true,
      dryRun: false,
      deleted: { customerRequest: 0, rejectedOrDeleted: 0, tooOld: 1 },
      deletedTotal: 1,
      contactsCleared: 0,
    });
    expect(await CustomerReview.countDocuments()).toBe(0);
    await make({ createdAt: ago(400, new Date()) });
    expect(await run("&dryRun=0", "post")).toMatchObject({ dryRun: false, deletedTotal: 1 });
    expect(JSON.stringify(console.log.mock.calls)).not.toMatch(/Asha|private words|9876543210|asha@/);
  });
});

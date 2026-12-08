import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// A2 Communication History, backend (owner-approved design 2026-12-06).
// Full Admin only (not a permission a staff role can be given), read-only:
//   GET /api/admin/mail-logs              the email log (A1 + A1b records)
//   GET /api/admin/mail-logs/export       the same filters as a CSV (max 5,000 rows)
//   GET /api/admin/customer-notifications one customer's in-site bell notifications
// One central list serves the Communication History page AND the customer's
// own page (?customerId=); there is no per-customer route.
// List filters: customer (name/email text), customerId, from / to (YYYY-MM-DD,
//   India calendar days), type, status (accepted|failed|skipped), reasonCode,
//   order (full id or the last 8 characters the admin screens show), audience
//   (customer = default, admin, all), page, limit (25 | 50 | 100, default 25).
// Newest first, ties broken by id. Items carry only: id, createdAt, customer
//   {id,name,email}, recipient, audience, type, subject, order {id,ref}, status,
//   reasonCode, notice, failureReason -- never the email body, sendId,
//   messageId, sentBy or source. "delivered" / "bounced" do not exist yet.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import MailLog from "../models/MailLog.js";
import Notification from "../models/Notification.js";
import Role from "../models/Role.js";
import { createUser, signToken, createProduct, createOrder } from "./helpers.js";

const LIST = "/api/admin/mail-logs";
const EXPORT = "/api/admin/mail-logs/export";
const NOTES = "/api/admin/customer-notifications";

let fullAdmin, adminToken;
let seq = 0;

beforeEach(async () => {
  fullAdmin = await createUser({ role: "admin", name: "Owner Admin" });
  adminToken = signToken(fullAdmin);
});

const get = (path, token = adminToken) => {
  const req = request(app).get(path);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};

// One MailLog record; every field overridable.
const mk = async (over = {}) => {
  seq += 1;
  return MailLog.create({
    sendId: `a2-test-${seq}-${new mongoose.Types.ObjectId()}`,
    messageId: over.status === "skipped" || over.status === "failed" ? null : `<m-${seq}@test>`,
    recipient: `person-${seq}@example.com`,
    role: "to",
    audience: "customer",
    type: "order_status",
    subject: `Subject ${seq}`,
    status: "accepted",
    ...over,
  });
};

const skipped = (over = {}) =>
  mk({ status: "skipped", reasonCode: "OPTED_OUT", type: "review_request", notice: "request", messageId: null, ...over });

const items = (res) => res.body.items;

describe("A2 authorization: Full Admin only, no write routes", () => {
  const PATHS = [LIST, EXPORT, `${NOTES}?customerId=${new mongoose.Types.ObjectId()}`];

  it.each(PATHS)("1. no login is refused: %s", async (path) => {
    expect((await get(path, null)).status).toBe(401);
  });

  it.each(PATHS)("2. a customer is refused: %s", async (path) => {
    const customer = await createUser();
    expect((await get(path, signToken(customer))).status).toBe(403);
  });

  it.each(PATHS)("3. restricted staff are refused even with every permission: %s", async (path) => {
    const role = await Role.create({
      name: "Mail Role",
      permissions: ["dashboard", "customers", "orders", "reports", "settings"],
      writeAccess: [],
    });
    const staff = await createUser({ role: "admin", adminRole: role._id, name: "Shop Staff" });
    expect((await get(path, signToken(staff))).status).toBe(403);
  });

  it("4. a Full Admin can read all three", async () => {
    const customer = await createUser();
    expect((await get(LIST)).status).toBe(200);
    expect((await get(EXPORT)).status).toBe(200);
    expect((await get(`${NOTES}?customerId=${customer._id}`)).status).toBe(200);
  });

  it("5. there is no way to create, change or delete a log or a notification through these paths", async () => {
    const customer = await createUser();
    const log = await mk();
    const note = await Notification.create({ user: customer._id, type: "loyalty_points", title: "T", message: "M" });
    for (const method of ["post", "put", "patch", "delete"]) {
      for (const path of [LIST, `${LIST}/${log._id}`, NOTES, `${NOTES}/${note._id}`]) {
        const res = await request(app)[method](path).set("Authorization", `Bearer ${adminToken}`).send({});
        expect([404, 405], `${method} ${path}`).toContain(res.status);
      }
    }
    expect(await MailLog.countDocuments()).toBe(1);
    expect(await Notification.countDocuments()).toBe(1);
  });
});

describe("A2 email log: filters, order and paging", () => {
  it("6. newest first, and records with the same time come out in one fixed order (by id, newest id first)", async () => {
    const same = new Date("2026-12-03T10:00:00Z");
    // Inserted in the opposite order to their ids, so an order that merely
    // follows insertion cannot pass: only an explicit id tie-break does.
    const highId = new mongoose.Types.ObjectId("6b15140000000000000000f2");
    const lowId = new mongoose.Types.ObjectId("6b15140000000000000000f1");
    await mk({ _id: highId, createdAt: same });
    await mk({ _id: lowId, createdAt: same });
    const newest = await mk({ createdAt: new Date("2026-12-04T10:00:00Z") });
    const oldest = await mk({ createdAt: new Date("2026-12-01T10:00:00Z") });

    const first = items(await get(LIST)).map((i) => i.id);
    const second = items(await get(LIST)).map((i) => i.id);

    expect(first).toEqual(second);
    expect(first[0]).toBe(String(newest._id));
    expect(first[3]).toBe(String(oldest._id));
    expect(first.slice(1, 3)).toEqual([String(highId), String(lowId)]); // id descending on a tie
  });

  it("7. customerId shows only that customer's records, never another customer's", async () => {
    const one = await createUser();
    const two = await createUser();
    await mk({ user: one._id, recipient: one.email });
    await mk({ user: one._id, recipient: one.email });
    await mk({ user: two._id, recipient: two.email });

    const res = await get(`${LIST}?customerId=${one._id}`);

    expect(res.status).toBe(200);
    expect(items(res)).toHaveLength(2);
    expect(items(res).every((i) => i.customer?.id === String(one._id))).toBe(true);
    expect(res.body.total).toBe(2);
  });

  it("8. customer text finds by name or by email, ignores case, and treats symbols literally", async () => {
    const asha = await createUser({ name: "Asha Verma", email: "asha.verma@example.com" });
    const other = await createUser({ name: "Bela Roy", email: "bela@example.com" });
    await mk({ user: asha._id, recipient: asha.email });
    await mk({ user: other._id, recipient: other.email });

    expect(items(await get(`${LIST}?customer=ASHA`))).toHaveLength(1);
    expect(items(await get(`${LIST}?customer=verma`))).toHaveLength(1);
    expect(items(await get(`${LIST}?customer=bela@example`))).toHaveLength(1);
    // "." and ".*" are plain characters, not patterns
    expect(items(await get(`${LIST}?customer=${encodeURIComponent("asha.verma")}`))).toHaveLength(1);
    expect(items(await get(`${LIST}?customer=${encodeURIComponent("as.a")}`))).toHaveLength(0);
    expect(items(await get(`${LIST}?customer=${encodeURIComponent(".*")}`))).toHaveLength(0);
  });

  it("9. a customer with no email address is still found by name", async () => {
    const noMail = await createUser({ name: "Chhaya Nobody" });
    await skipped({ user: noMail._id, recipient: null, reasonCode: "NO_EMAIL" });

    const res = await get(`${LIST}?customer=chhaya`);

    expect(items(res)).toHaveLength(1);
    expect(items(res)[0].recipient).toBeNull();
    expect(items(res)[0].customer.name).toBe("Chhaya Nobody");
  });

  it("10. type, status and reasonCode filters", async () => {
    await mk({ type: "order_status", status: "accepted" });
    await mk({ type: "otp", status: "failed", failureReason: "HTTP 400: bad" });
    await skipped({ reasonCode: "OPTED_OUT" });
    await skipped({ reasonCode: "NO_EMAIL", recipient: null });

    expect(items(await get(`${LIST}?type=otp`))).toHaveLength(1);
    expect(items(await get(`${LIST}?status=accepted`))).toHaveLength(1);
    expect(items(await get(`${LIST}?status=failed`))).toHaveLength(1);
    expect(items(await get(`${LIST}?status=skipped`))).toHaveLength(2);
    expect(items(await get(`${LIST}?reasonCode=NO_EMAIL`))).toHaveLength(1);
    expect(items(await get(`${LIST}?status=skipped&reasonCode=OPTED_OUT&type=review_request`))).toHaveLength(1);
  });

  it("11. a skipped email is never reported or filtered as failed", async () => {
    await skipped();
    const failed = await mk({ status: "failed", failureReason: "HTTP 429: slow down" });

    const res = await get(`${LIST}?status=failed`);

    expect(items(res).map((i) => i.id)).toEqual([String(failed._id)]);
    const all = items(await get(LIST));
    expect(all.find((i) => i.reasonCode === "OPTED_OUT").status).toBe("skipped");
  });

  it("12. from / to are India calendar days: 23:59:59 IST belongs to the earlier day", async () => {
    const lateDec5 = await mk({ createdAt: new Date("2026-12-05T18:29:59Z") }); // 23:59:59 IST on 5 Dec
    const earlyDec6 = await mk({ createdAt: new Date("2026-12-05T18:30:00Z") }); // 00:00:00 IST on 6 Dec

    const dec6 = items(await get(`${LIST}?from=2026-12-06&to=2026-12-06`)).map((i) => i.id);
    const dec5 = items(await get(`${LIST}?from=2026-12-05&to=2026-12-05`)).map((i) => i.id);
    const both = items(await get(`${LIST}?from=2026-12-05&to=2026-12-06`));

    expect(dec6).toEqual([String(earlyDec6._id)]);
    expect(dec5).toEqual([String(lateDec5._id)]);
    expect(both).toHaveLength(2);
  });

  it("13. order filter accepts the full id or the last 8 characters (any case) and nothing else matches", async () => {
    const customer = await createUser();
    const product = await createProduct();
    const orderA = await createOrder({ user: customer, products: [product] });
    const orderB = await createOrder({ user: customer, products: [product] });
    await mk({ user: customer._id, order: orderA._id });
    await mk({ user: customer._id, order: orderB._id });
    await mk({ user: customer._id });

    const full = items(await get(`${LIST}?order=${orderA._id}`));
    const short = items(await get(`${LIST}?order=${String(orderA._id).slice(-8)}`));
    const upper = items(await get(`${LIST}?order=${String(orderA._id).slice(-8).toUpperCase()}`));
    const none = items(await get(`${LIST}?order=00000000`));

    expect(full).toHaveLength(1);
    expect(full[0].order).toEqual({ id: String(orderA._id), ref: String(orderA._id).slice(-8).toUpperCase() });
    expect(short.map((i) => i.id)).toEqual(full.map((i) => i.id));
    expect(upper.map((i) => i.id)).toEqual(full.map((i) => i.id));
    expect(none).toHaveLength(0);
  });

  it("14. admin copies are hidden by default; audience=admin shows only them; audience=all shows both", async () => {
    await mk({ audience: "customer", recipient: "cust@example.com" });
    await mk({ audience: "admin", role: "bcc", type: "admin_review_copy", recipient: "owner@example.com" });

    expect(items(await get(LIST))).toHaveLength(1);
    expect(items(await get(`${LIST}?audience=customer`))).toHaveLength(1);
    expect(items(await get(`${LIST}?audience=admin`)).map((i) => i.audience)).toEqual(["admin"]);
    expect(items(await get(`${LIST}?audience=all`))).toHaveLength(2);
  });

  it("15. paging: default 25, limits 25/50/100 only, page and totals", async () => {
    await MailLog.insertMany(
      Array.from({ length: 60 }, (_, i) => ({
        sendId: `bulk-${i}-${new mongoose.Types.ObjectId()}`,
        recipient: `bulk-${i}@example.com`,
        role: "to",
        audience: "customer",
        type: "order_status",
        status: "accepted",
        createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)),
      })),
    );

    const first = await get(LIST);
    expect(items(first)).toHaveLength(25);
    expect(first.body).toMatchObject({ page: 1, limit: 25, total: 60, totalPages: 3 });

    const third = await get(`${LIST}?page=3`);
    expect(items(third)).toHaveLength(10);

    expect(items(await get(`${LIST}?limit=50`))).toHaveLength(50);
    expect(items(await get(`${LIST}?limit=100`))).toHaveLength(60);
    for (const bad of ["30", "0", "101", "-5", "abc"]) {
      expect((await get(`${LIST}?limit=${bad}`)).status, `limit=${bad}`).toBe(400);
    }
    expect((await get(`${LIST}?page=0`)).status).toBe(400);
  });

  it("16. a bad filter value is a 400, not an empty list or a server error", async () => {
    const bad = [
      "status=delivered", // not stored yet
      "status=bounced",
      "type=not_a_type",
      "reasonCode=ALREADY_SENT", // not a real code
      "from=2026-13-40",
      "from=2026-02-31", // a day that does not exist must not roll over into March
      "to=2026-04-31",
      "to=yesterday",
      "from=2026-12-06&to=2026-12-01",
      "customerId=abc",
      "order=xyz",
      "audience=everyone",
      "customer=" + "x".repeat(101),
    ];
    for (const query of bad) {
      expect((await get(`${LIST}?${query}`)).status, query).toBe(400);
    }
    // a real leap day is fine
    expect((await get(`${LIST}?from=2028-02-29&to=2028-02-29`)).status).toBe(200);
  });

  it("17. the same filter given twice, or as an object, cannot be used to slip a query operator in", async () => {
    await mk();
    for (const query of ["status[$ne]=failed", "type[$regex]=.*", "customerId[$ne]=1", "status=accepted&status=failed"]) {
      expect((await get(`${LIST}?${query}`)).status, query).toBe(400);
    }
  });
});

describe("A2 email log: what each row says", () => {
  it("18. a row shows customer, address, type, subject, order, status and reason", async () => {
    const customer = await createUser({ name: "Dev Customer" });
    const product = await createProduct();
    const order = await createOrder({ user: customer, products: [product] });
    await skipped({
      user: customer._id,
      order: order._id,
      recipient: customer.email,
      subject: "How was your order?",
      notice: "feedback",
      reasonCode: "CLAIM_UNCONFIRMED",
    });

    const [row] = items(await get(`${LIST}?customerId=${customer._id}`));

    expect(row).toMatchObject({
      customer: { id: String(customer._id), name: "Dev Customer", email: customer.email },
      recipient: customer.email,
      audience: "customer",
      type: "review_request",
      subject: "How was your order?",
      order: { id: String(order._id), ref: String(order._id).slice(-8).toUpperCase() },
      status: "skipped",
      reasonCode: "CLAIM_UNCONFIRMED",
      notice: "feedback",
    });
    expect(typeof row.createdAt).toBe("string");
  });

  it("19. a failed row shows its (already hidden-token) reason; an accepted row has none", async () => {
    await mk({ status: "failed", failureReason: "HTTP 429: slow down" });
    await mk({ status: "accepted" });

    const rows = items(await get(LIST));

    expect(rows.find((r) => r.status === "failed").failureReason).toBe("HTTP 429: slow down");
    expect(rows.find((r) => r.status === "accepted").failureReason ?? null).toBeNull();
  });

  it("20. a row never carries the email body, ids from the provider, the sender or the source", async () => {
    const customer = await createUser();
    const record = await mk({ user: customer._id, recipient: customer.email, messageId: "<secret-provider-id@smtp>", sentBy: fullAdmin._id });

    const res = await get(LIST);
    const row = items(res)[0];

    expect(Object.keys(row).sort()).toEqual(
      ["audience", "createdAt", "customer", "failureReason", "id", "notice", "order", "reasonCode", "recipient", "status", "subject", "type", "whatsapp"].sort(),
    );
    const text = JSON.stringify(res.body);
    for (const hidden of [record.sendId, "secret-provider-id", "sentBy", "messageId", "sendId", "html", "body", "token", "otp"]) {
      expect(text.toLowerCase(), hidden).not.toContain(hidden.toLowerCase());
    }
  });
});

describe("A2 CSV export", () => {
  const csv = async (query = "") => {
    const res = await get(`${EXPORT}${query ? `?${query}` : ""}`);
    return { res, text: res.text, lines: res.text.replace(/\r\n/g, "\n").trim().split("\n") };
  };

  it("21. a CSV download that follows the same filters, with a header row and no hidden fields", async () => {
    await mk({ type: "otp", recipient: "keep@example.com" });
    await mk({ type: "order_status", recipient: "drop@example.com" });

    const { res, text, lines } = await csv("type=otp");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="[^"]*\.csv"/);
    expect(lines).toHaveLength(2); // header + the one matching row
    expect(text).toContain("keep@example.com");
    expect(text).not.toContain("drop@example.com");
    const header = lines[0].toLowerCase();
    for (const column of ["date", "customer", "email", "type", "subject", "order", "status", "reason"]) {
      expect(header, column).toContain(column);
    }
    for (const hidden of ["sendid", "messageid", "sentby", "source"]) expect(header).not.toContain(hidden);
    // the admin site may sit on another address than the API: the browser can
    // only read the "cut short" flag if the server lets it
    expect(res.headers["access-control-expose-headers"]).toMatch(/x-export-truncated/i);
  });

  it("22. a cell that starts like a spreadsheet formula is written as text, and quotes and commas are escaped", async () => {
    await mk({ subject: '=HYPERLINK("http://evil.example","click")' });
    await mk({ subject: "+1+1" });
    await mk({ subject: "-2+3" });
    await mk({ subject: "@SUM(A1)" });
    await mk({ subject: 'Hello, "world"' });

    const { text } = await csv();

    expect(text).toContain(`"'=HYPERLINK(""http://evil.example"",""click"")"`);
    expect(text).toContain(`'+1+1`);
    expect(text).toContain(`'-2+3`);
    expect(text).toContain(`'@SUM(A1)`);
    expect(text).toContain(`"Hello, ""world"""`);
    // no cell starts with a bare formula character
    for (const line of text.split("\n").slice(1)) {
      for (const cell of line.split(",")) expect(/^"?[=+\-@]/.test(cell), cell).toBe(false);
    }
  });

  it("23. at most 5,000 rows, and the response says when it was cut short", async () => {
    await MailLog.insertMany(
      Array.from({ length: 5001 }, (_, i) => ({
        sendId: `cap-${i}-${new mongoose.Types.ObjectId()}`,
        recipient: `cap-${i}@example.com`,
        role: "to",
        audience: "customer",
        type: "order_status",
        status: "accepted",
        createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, 0) + i * 1000),
      })),
    );

    const { res, lines } = await csv();

    expect(lines).toHaveLength(5001); // header + 5,000
    expect(res.headers["x-export-truncated"]).toBe("true");
  }, 60000);

  it("24. a short export is not marked as cut short", async () => {
    await mk();
    const { res } = await csv();
    expect(res.headers["x-export-truncated"]).toBe("false");
  });

  it("25. a bad filter on the export is a 400 too", async () => {
    expect((await get(`${EXPORT}?status=delivered`)).status).toBe(400);
    expect((await get(`${EXPORT}?from=not-a-date`)).status).toBe(400);
  });
});

describe("A2 customer bell notifications (read-only)", () => {
  const note = (user, over = {}) =>
    Notification.create({ user: user._id, type: "loyalty_points", title: "Points added", message: "+50 points", link: "/loyalty-history", ...over });

  it("26. a customer id is required, must be valid, and must exist", async () => {
    expect((await get(NOTES)).status).toBe(400);
    expect((await get(`${NOTES}?customerId=abc`)).status).toBe(400);
    expect((await get(`${NOTES}?customerId=${new mongoose.Types.ObjectId()}`)).status).toBe(404);
  });

  it("27. only that customer's notifications, newest first, with name, type, title, message and read state", async () => {
    const one = await createUser({ name: "Esha One" });
    const two = await createUser({ name: "Farid Two" });
    await note(one, { title: "Older", createdAt: new Date("2026-12-01T10:00:00Z") });
    await note(one, { title: "Newer", isRead: true, type: "order_status", createdAt: new Date("2026-12-04T10:00:00Z") });
    await note(two, { title: "Not yours" });

    const res = await get(`${NOTES}?customerId=${one._id}`);

    expect(res.status).toBe(200);
    expect(res.body.customer).toMatchObject({ id: String(one._id), name: "Esha One" });
    expect(items(res).map((n) => n.title)).toEqual(["Newer", "Older"]);
    expect(items(res)[0]).toMatchObject({ type: "order_status", message: "+50 points", isRead: true });
    expect(JSON.stringify(res.body)).not.toContain("Not yours");
    expect(res.body.total).toBe(2);
  });

  it("28. type and read-state filters and paging", async () => {
    const customer = await createUser();
    await note(customer, { type: "loyalty_points", isRead: false });
    await note(customer, { type: "loyalty_points", isRead: true });
    await note(customer, { type: "price_drop", isRead: false });

    expect(items(await get(`${NOTES}?customerId=${customer._id}&type=loyalty_points`))).toHaveLength(2);
    expect(items(await get(`${NOTES}?customerId=${customer._id}&isRead=false`))).toHaveLength(2);
    expect(items(await get(`${NOTES}?customerId=${customer._id}&isRead=true`))).toHaveLength(1);
    expect((await get(`${NOTES}?customerId=${customer._id}&type=nope`)).status).toBe(400);
    expect((await get(`${NOTES}?customerId=${customer._id}&limit=30`)).status).toBe(400);
    expect((await get(`${NOTES}?customerId=${customer._id}&limit=25`)).body.limit).toBe(25);
  });

  it("29. looking at notifications does not mark them read", async () => {
    const customer = await createUser();
    await note(customer);

    await get(`${NOTES}?customerId=${customer._id}`);

    expect(await Notification.countDocuments({ user: customer._id, isRead: false })).toBe(1);
  });
});

describe("A2 regression: nothing existing changes", () => {
  it("30. the admin header bell and the customer page keep working", async () => {
    const customer = await createUser();
    expect((await get("/api/admin/notifications")).status).toBe(200);
    expect((await get(`/api/admin/customers/${customer._id}`)).status).toBe(200);
  });

  it("31. reading the log never writes to it", async () => {
    await mk();
    await get(LIST);
    await get(EXPORT);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await MailLog.countDocuments()).toBe(1);
  });
});

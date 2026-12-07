import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// Customer picker, "click to see customers" (owner-approved design 2026-12-07,
// Option B; the owner then asked for ALL customers, not only 8). Clicking the
// empty Customer box lists every customer (up to a safety ceiling of 500):
//   GET /api/admin/customer-search?recent=1
//   1. customers who had an email ATTEMPTED (status accepted or failed, not
//      skipped) in the last 90 days, the latest email first;
//   2. then all the other customers, A-Z. Nobody twice.
// Customers only (never admin or staff accounts, even if they were emailed).
// Items are still only { id, name, email }. Full Admin only, read-only.
// Exactly one of q / id / recent; recent accepts only the value 1.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import MailLog from "../models/MailLog.js";
import Role from "../models/Role.js";
import User from "../models/User.js";
import { createUser, signToken } from "./helpers.js";

const SEARCH = "/api/admin/customer-search";
const DAY = 24 * 60 * 60 * 1000;
let adminToken;
let seq = 0;

beforeEach(async () => {
  adminToken = signToken(await createUser({ role: "admin", name: "Zed Owner", email: "zed-owner@example.com" }));
});

const get = (path, token = adminToken) => {
  const req = request(app).get(path);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};
const names = (res) => res.body.items.map((item) => item.name);
const customer = (name) => createUser({ name, email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com` });

// One email record for a user, `daysAgo` days old.
const emailed = (user, daysAgo, status = "accepted") => {
  seq += 1;
  return MailLog.create({
    sendId: `recent-${seq}-${new mongoose.Types.ObjectId()}`,
    recipient: user.email,
    role: "to",
    audience: "customer",
    type: "order_status",
    status,
    ...(status === "skipped" ? { reasonCode: "OPTED_OUT", recipient: null } : {}),
    user: user._id,
    createdAt: new Date(Date.now() - daysAgo * DAY),
  });
};

const makeTen = async () => {
  const out = [];
  for (let i = 1; i <= 10; i += 1) out.push(await customer(`Cust ${String(i).padStart(2, "0")}`));
  return out;
};

describe("recent customers: who may ask", () => {
  it("1. no login is refused, a customer is refused, restricted staff are refused, a Full Admin can ask", async () => {
    await customer("Cust 01");
    expect((await get(`${SEARCH}?recent=1`, null)).status).toBe(401);
    expect((await get(`${SEARCH}?recent=1`, signToken(await createUser()))).status).toBe(403);
    const role = await Role.create({ name: "Recent Role", permissions: ["dashboard", "customers", "orders"], writeAccess: [] });
    const staff = await createUser({ role: "admin", adminRole: role._id });
    expect((await get(`${SEARCH}?recent=1`, signToken(staff))).status).toBe(403);
    const res = await get(`${SEARCH}?recent=1`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe("recent customers: what comes back", () => {
  it("2. every customer (not just 8), and only id, name and email", async () => {
    await makeTen();
    const res = await get(`${SEARCH}?recent=1`);
    expect(res.body.items).toHaveLength(10);
    for (const item of res.body.items) expect(Object.keys(item).sort()).toEqual(["email", "id", "name"]);
    const text = JSON.stringify(res.body).toLowerCase();
    for (const hidden of ["mobile", "password", "loyalty", "createdat", "lastemail", "token"]) expect(text, hidden).not.toContain(hidden);
  });

  it("3. recently emailed customers first (latest email first), then the others A-Z", async () => {
    const c = await makeTen();
    await emailed(c[4], 1); // Cust 05: yesterday
    await emailed(c[2], 2); // Cust 03: two days ago
    await emailed(c[8], 3); // Cust 09: three days ago

    const res = await get(`${SEARCH}?recent=1`);

    expect(names(res)).toEqual(["Cust 05", "Cust 03", "Cust 09", "Cust 01", "Cust 02", "Cust 04", "Cust 06", "Cust 07", "Cust 08", "Cust 10"]);
  });

  it("4. nobody appears twice: many emails to one customer, and a recent customer is not repeated in the A-Z part", async () => {
    const c = await makeTen();
    for (const days of [1, 2, 3, 4]) await emailed(c[0], days); // Cust 01 has four emails
    await emailed(c[1], 5);

    const list = names(await get(`${SEARCH}?recent=1`));

    expect(list.slice(0, 2)).toEqual(["Cust 01", "Cust 02"]);
    expect(new Set(list).size).toBe(list.length);
    expect(list).toEqual(["Cust 01", "Cust 02", "Cust 03", "Cust 04", "Cust 05", "Cust 06", "Cust 07", "Cust 08", "Cust 09", "Cust 10"]);
  });

  it("5. admin and staff accounts never appear, even if they were emailed", async () => {
    const [first] = await makeTen();
    const boss = await createUser({ role: "admin", name: "Aaa Boss", email: "aaa.boss@example.com" });
    await emailed(boss, 1);
    await emailed(first, 2);

    const list = names(await get(`${SEARCH}?recent=1`));

    expect(list).not.toContain("Aaa Boss");
    expect(list).not.toContain("Zed Owner");
    expect(list[0]).toBe("Cust 01");
  });

  it("6. an email older than 90 days does not make a customer 'recent'; one inside 90 days does", async () => {
    const c = await makeTen();
    await emailed(c[9], 100); // Cust 10: 100 days ago -> not recent
    await emailed(c[7], 80); // Cust 08: 80 days ago -> recent

    const list = names(await get(`${SEARCH}?recent=1`));

    expect(list[0]).toBe("Cust 08");
    // the 100-day-old email does not lift Cust 10: it stays in the A-Z part, last
    expect(list.slice(1)).toEqual(["Cust 01", "Cust 02", "Cust 03", "Cust 04", "Cust 05", "Cust 06", "Cust 07", "Cust 09", "Cust 10"]);
  });

  it("7. a skipped record is not an email: it does not make a customer recent", async () => {
    const c = await makeTen();
    await emailed(c[9], 1, "skipped");

    const list = names(await get(`${SEARCH}?recent=1`));

    expect(list).toEqual(["Cust 01", "Cust 02", "Cust 03", "Cust 04", "Cust 05", "Cust 06", "Cust 07", "Cust 08", "Cust 09", "Cust 10"]);
  });

  it("8. a failed email counts as an attempt", async () => {
    const c = await makeTen();
    await emailed(c[9], 1, "failed");

    expect(names(await get(`${SEARCH}?recent=1`))[0]).toBe("Cust 10");
  });

  it("9. a few customers give all of them, and none at all gives an empty list", async () => {
    const empty = await get(`${SEARCH}?recent=1`);
    expect(empty.status).toBe(200);
    expect(empty.body.items).toEqual([]);

    await customer("Bela Roy");
    await customer("Asha Verma");
    expect(names(await get(`${SEARCH}?recent=1`))).toEqual(["Asha Verma", "Bela Roy"]);
  });
});

describe("recent customers: the safety ceiling of 500", () => {
  // Bulk-inserted (no per-customer hashing), so 501 customers is quick.
  const bulk = (count) =>
    User.insertMany(
      Array.from({ length: count }, (_, i) => {
        const n = String(i + 1).padStart(3, "0");
        return { name: `Bulk ${n}`, email: `bulk.${n}@example.com`, password: "not-used-directly", mobile: `91${String(i).padStart(8, "0")}` };
      }),
    );

  it("13. exactly 500 customers: all 500 come back", async () => {
    await bulk(500);
    const res = await get(`${SEARCH}?recent=1`);
    expect(res.body.items).toHaveLength(500);
    expect(new Set(res.body.items.map((item) => item.id)).size).toBe(500);
  });

  it("14. 501 customers: only 500 come back, recently emailed first, then A-Z, nobody twice, and the same every time", async () => {
    const all = await bulk(501);
    const last = all.find((u) => u.name === "Bulk 501"); // A-Z last, but recently emailed
    await emailed(last, 1);

    const first = await get(`${SEARCH}?recent=1`);
    const second = await get(`${SEARCH}?recent=1`);

    expect(first.body.items).toHaveLength(500);
    expect(first.body.items[0].name).toBe("Bulk 501"); // the recent one leads
    expect(first.body.items[1].name).toBe("Bulk 001");
    expect(first.body.items[499].name).toBe("Bulk 499"); // the A-Z part is cut after 499; "Bulk 500" is the one left out
    expect(new Set(first.body.items.map((item) => item.id)).size).toBe(500);
    expect(second.body.items).toEqual(first.body.items);
  }, 60000);
});

describe("recent customers: more than 500 recently emailed", () => {
  it("15. 501 customers all emailed in the last 90 days: still only 500, the most recently emailed ones, nobody twice", async () => {
    const people = await User.insertMany(
      Array.from({ length: 501 }, (_, i) => {
        const n = String(i + 1).padStart(3, "0");
        return { name: `Bulk ${n}`, email: `bulk.${n}@example.com`, password: "not-used-directly", mobile: `92${String(i).padStart(8, "0")}` };
      }),
    );
    // Bulk 001 was emailed 1 hour ago, Bulk 002 two hours ago ... Bulk 501 501 hours ago.
    await MailLog.insertMany(
      people.map((person, i) => ({
        sendId: `many-${i}-${new mongoose.Types.ObjectId()}`,
        recipient: person.email,
        role: "to",
        audience: "customer",
        type: "order_status",
        status: "accepted",
        user: person._id,
        createdAt: new Date(Date.now() - (i + 1) * 60 * 60 * 1000),
      })),
    );

    const res = await get(`${SEARCH}?recent=1`);

    expect(res.body.items).toHaveLength(500);
    expect(new Set(res.body.items.map((item) => item.id)).size).toBe(500);
    expect(res.body.items[0].name).toBe("Bulk 001");
    expect(res.body.items[499].name).toBe("Bulk 500");
    expect(res.body.items.map((item) => item.name)).not.toContain("Bulk 501"); // the least recently emailed is the one left out
  }, 60000);
});

describe("recent customers: what is refused, and the old searches", () => {
  beforeEach(async () => {
    await customer("Asha Verma");
  });

  it("10. recent must be exactly 1 and used alone", async () => {
    const id = new mongoose.Types.ObjectId();
    for (const query of ["recent=0", "recent=true", "recent=yes", "recent=2", "recent=", "recent=1&q=asha", `recent=1&id=${id}`, "recent=1&limit=5", "recent=1&recent=1"]) {
      expect((await get(`${SEARCH}?${query}`)).status, query).toBe(400);
    }
    expect((await get(`${SEARCH}?recent=1`)).status).toBe(200);
  });

  it("11. q and id still work as before", async () => {
    const found = await get(`${SEARCH}?q=asha`);
    expect(names(found)).toEqual(["Asha Verma"]);
    const one = await get(`${SEARCH}?id=${found.body.items[0].id}`);
    expect(one.body.items).toHaveLength(1);
    expect((await get(`${SEARCH}?q=a`)).status).toBe(400); // still needs 2 letters
  });

  it("12. asking for the list never writes anything", async () => {
    const before = [await User.countDocuments(), await MailLog.countDocuments()];
    await get(`${SEARCH}?recent=1`);
    await get(`${SEARCH}?recent=1`);
    expect([await User.countDocuments(), await MailLog.countDocuments()]).toEqual(before);
  });
});

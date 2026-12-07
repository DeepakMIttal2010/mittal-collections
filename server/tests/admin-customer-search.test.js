import { describe, expect, it, vi, beforeEach } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

// A2 UI follow-up (owner-approved design 2026-12-07): a slim customer search
// for the Communication History pickers, so the page no longer downloads the
// whole customer list (with mobile numbers and addresses) just to find one.
//   GET /api/admin/customer-search?q=<text>   suggestions, at most 8
//   GET /api/admin/customer-search?id=<id>    one customer (a link such as
//                                              ?customerId= needs the name)
// Full Admin only (same rule as the other Communication History routes),
// read-only. Customers only (not admins/staff). Matches name or email,
// ignoring case; symbols are plain characters, not patterns. Returns only
// id, name and email -- never mobile, address, points, password or flags.
// Exactly one of q / id; q is 2 to 100 characters after trimming; any other
// parameter is refused with 400.

vi.mock("../config/mailer.js", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import "./setup.js";
import app from "../app.js";
import Role from "../models/Role.js";
import { createUser, signToken } from "./helpers.js";

const SEARCH = "/api/admin/customer-search";
let adminToken;

beforeEach(async () => {
  adminToken = signToken(await createUser({ role: "admin", name: "Owner Admin", email: "owner-admin@example.com" }));
});

const get = (path, token = adminToken) => {
  const req = request(app).get(path);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};
const names = (res) => res.body.items.map((item) => item.name);

describe("customer search: who may use it", () => {
  it("1. no login is refused", async () => {
    expect((await get(`${SEARCH}?q=asha`, null)).status).toBe(401);
  });

  it("2. a customer is refused", async () => {
    const customer = await createUser();
    expect((await get(`${SEARCH}?q=asha`, signToken(customer))).status).toBe(403);
  });

  it("3. restricted staff are refused even with every permission", async () => {
    const role = await Role.create({ name: "Search Role", permissions: ["dashboard", "customers", "orders"], writeAccess: [] });
    const staff = await createUser({ role: "admin", adminRole: role._id });
    expect((await get(`${SEARCH}?q=asha`, signToken(staff))).status).toBe(403);
    expect((await get(`${SEARCH}?id=${new mongoose.Types.ObjectId()}`, signToken(staff))).status).toBe(403);
  });

  it("4. a Full Admin can search", async () => {
    await createUser({ name: "Asha Verma", email: "asha@example.com" });
    const res = await get(`${SEARCH}?q=asha`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(names(res)).toEqual(["Asha Verma"]);
  });

  it("5. it is read-only: no way to create, change or delete through this path", async () => {
    const customer = await createUser({ name: "Asha Verma" });
    for (const method of ["post", "put", "patch", "delete"]) {
      for (const path of [SEARCH, `${SEARCH}/${customer._id}`]) {
        const res = await request(app)[method](path).set("Authorization", `Bearer ${adminToken}`).send({});
        expect([404, 405], `${method} ${path}`).toContain(res.status);
      }
    }
  });
});

describe("customer search: what it finds", () => {
  it("6. matches the name or the email, ignoring case", async () => {
    await createUser({ name: "Asha Verma", email: "asha.verma@example.com" });
    await createUser({ name: "Bela Roy", email: "bela@example.com" });

    expect(names(await get(`${SEARCH}?q=ASHA`))).toEqual(["Asha Verma"]);
    expect(names(await get(`${SEARCH}?q=verma`))).toEqual(["Asha Verma"]);
    expect(names(await get(`${SEARCH}?q=bela@example`))).toEqual(["Bela Roy"]);
    expect(names(await get(`${SEARCH}?q=${encodeURIComponent("  roy  ")}`))).toEqual(["Bela Roy"]);
  });

  it("7. symbols are plain characters, not patterns", async () => {
    await createUser({ name: "Asha Verma", email: "asha.verma@example.com" });
    expect(names(await get(`${SEARCH}?q=${encodeURIComponent("asha.verma")}`))).toEqual(["Asha Verma"]);
    expect(names(await get(`${SEARCH}?q=${encodeURIComponent("as.a")}`))).toEqual([]);
    expect(names(await get(`${SEARCH}?q=${encodeURIComponent(".*")}`))).toEqual([]);
    expect(names(await get(`${SEARCH}?q=${encodeURIComponent("(a|b)")}`))).toEqual([]);
  });

  it("8. customers only: an admin or staff account with the same name is never suggested", async () => {
    await createUser({ name: "Asha Verma", email: "asha@example.com" });
    await createUser({ role: "admin", name: "Asha Admin", email: "asha-admin@example.com" });

    expect(names(await get(`${SEARCH}?q=asha`))).toEqual(["Asha Verma"]);
  });

  it("9. at most 8 suggestions, in name order", async () => {
    for (let i = 12; i >= 1; i -= 1) {
      await createUser({ name: `Priya ${String(i).padStart(2, "0")}`, email: `priya${i}@example.com` });
    }

    const res = await get(`${SEARCH}?q=priya`);

    expect(res.body.items).toHaveLength(8);
    expect(names(res)).toEqual(Array.from({ length: 8 }, (_, i) => `Priya ${String(i + 1).padStart(2, "0")}`));
  });

  it("10. nothing found is an empty list, not an error", async () => {
    const res = await get(`${SEARCH}?q=zzzzzz`);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });
});

describe("customer search: what it returns", () => {
  it("11. only id, name and email: no mobile, address, points, password or flags", async () => {
    const customer = await createUser({
      name: "Asha Verma",
      email: "asha@example.com",
      mobile: "9000000099",
      loyaltyPoints: 120,
      isBlocked: true,
    });

    const res = await get(`${SEARCH}?q=asha`);

    expect(res.body.items).toEqual([{ id: String(customer._id), name: "Asha Verma", email: "asha@example.com" }]);
    const text = JSON.stringify(res.body);
    for (const hidden of ["9000000099", "mobile", "password", "loyalty", "isBlocked", "address", "token"]) {
      expect(text.toLowerCase(), hidden).not.toContain(hidden.toLowerCase());
    }
  });

  it("12. ?id= returns that one customer, 404 when there is none, 400 for a bad id", async () => {
    const customer = await createUser({ name: "Asha Verma", email: "asha@example.com" });
    await createUser({ name: "Bela Roy", email: "bela@example.com" });

    const found = await get(`${SEARCH}?id=${customer._id}`);
    expect(found.status).toBe(200);
    expect(found.body.items).toEqual([{ id: String(customer._id), name: "Asha Verma", email: "asha@example.com" }]);

    expect((await get(`${SEARCH}?id=${new mongoose.Types.ObjectId()}`)).status).toBe(404);
    expect((await get(`${SEARCH}?id=abc`)).status).toBe(400);
  });

  it("13. ?id= will not return an admin or staff account", async () => {
    const admin = await createUser({ role: "admin", name: "Owner Two", email: "owner2@example.com" });
    expect((await get(`${SEARCH}?id=${admin._id}`)).status).toBe(404);
  });
});

describe("customer search: what is refused", () => {
  beforeEach(async () => {
    await createUser({ name: "Asha Verma", email: "asha@example.com" });
  });

  it("14. a query that is missing, too short or too long is a 400", async () => {
    for (const query of ["", "q=", "q=a", `q=${encodeURIComponent(" a ")}`, `q=${"x".repeat(101)}`]) {
      expect((await get(`${SEARCH}${query ? `?${query}` : ""}`)).status, query).toBe(400);
    }
    expect((await get(`${SEARCH}?q=as`)).status).toBe(200); // two letters is enough
  });

  it("15. q and id together, or any other parameter, is a 400", async () => {
    const id = new mongoose.Types.ObjectId();
    for (const query of [`q=asha&id=${id}`, "q=asha&limit=100", "q=asha&role=admin", "q[$ne]=x", "q=asha&q=bela", "name=asha"]) {
      expect((await get(`${SEARCH}?${query}`)).status, query).toBe(400);
    }
  });

  it("16. looking customers up never writes anything", async () => {
    const before = await (await import("../models/User.js")).default.countDocuments();
    await get(`${SEARCH}?q=asha`);
    await get(`${SEARCH}?q=zzzzzz`);
    expect(await (await import("../models/User.js")).default.countDocuments()).toBe(before);
  });
});

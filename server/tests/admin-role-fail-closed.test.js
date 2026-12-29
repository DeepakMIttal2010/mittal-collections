import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

// Full Admin is "an admin with no role" (adminRole: null). A staff account whose role document is gone,
// or whose adminRole holds junk, also loads as "no role" -- it must be refused, never treated as a
// Full Admin. See utils/adminRoleStatus.js.

const { verifyIdToken, sendEmail } = vi.hoisted(() => {
  // Read by the rate limiters when app.js loads: this file calls every admin route.
  process.env.DISABLE_AUTH_RATE_LIMIT = "true";
  return { verifyIdToken: vi.fn(), sendEmail: vi.fn() };
});
vi.mock("../config/mailer.js", () => ({ sendEmail }));
vi.mock("google-auth-library", () => ({
  OAuth2Client: vi.fn().mockImplementation(function () {
    return { verifyIdToken };
  }),
}));

import "./setup.js";
import app from "../app.js";
import Role from "../models/Role.js";
import User from "../models/User.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { createUser, signToken } from "./helpers.js";

const FULL_ADMIN_ONLY = ["/api/it-visits/report", "/api/admin/audit-log", "/api/admin/mail-logs"];
const REFUSAL = "Your staff access is not set up correctly. Please contact the owner.";
const PASSWORD = "correct-horse-1";

const get = (path, user) => request(app).get(path).set("Authorization", `Bearer ${signToken(user)}`);

// Written with the driver, not Mongoose: Mongoose would refuse to store most of these values.
const adminWithRawRole = async (adminRole, overrides = {}) => {
  const user = await createUser({ role: "admin", ...overrides });
  await User.collection.updateOne({ _id: user._id }, adminRole === undefined ? { $unset: { adminRole: "" } } : { $set: { adminRole } });
  return user;
};
const staffWithMissingRole = (overrides) => adminWithRawRole(new mongoose.Types.ObjectId(), overrides);
const login = (user, password = PASSWORD) => request(app).post("/api/auth/login").send({ email: user.email, password });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const BROKEN_VALUES = [
  ["a role that no longer exists", () => new mongoose.Types.ObjectId()],
  ["the id of a missing role stored as text", () => String(new mongoose.Types.ObjectId())],
  ["free text", () => "not-an-id"],
  ["an empty string", () => ""],
  ["a number", () => 0],
  ["false", () => false],
  ["an empty object", () => ({})],
  ["an empty array", () => []],
  ["an array holding null", () => [null]],
];

describe("Admin API: a staff account with a missing or invalid role", () => {
  it.each(BROKEN_VALUES)("is refused when adminRole is %s", async (_label, value) => {
    const user = await adminWithRawRole(value());

    for (const path of [...FULL_ADMIN_ONLY, "/api/roles", "/api/contact/admin"]) {
      const res = await get(path, user);
      expect({ path, status: res.status, body: res.body }).toEqual({ path, status: 403, body: { success: false, message: REFUSAL } });
    }
  });

  it("is refused after its role is deleted directly in the database, on the very next request", async () => {
    const role = await Role.create({ name: "Temp", permissions: ["roles"] });
    const staff = await createUser({ role: "admin", adminRole: role._id });
    expect((await get("/api/roles", staff)).status).toBe(200);

    await Role.collection.deleteOne({ _id: role._id });

    expect((await get("/api/roles", staff)).status).toBe(403);
  });

  it("cannot create a Full Admin or promote another admin", async () => {
    const broken = await staffWithMissingRole();
    const role = await Role.create({ name: "Reports", permissions: ["reports"] });
    const other = await createUser({ role: "admin", adminRole: role._id });
    const auth = { Authorization: `Bearer ${signToken(broken)}` };

    const created = await request(app).post("/api/admin/staff").set(auth).send({ name: "X", email: "x@example.com", password: "secret123" });
    const promoted = await request(app).put(`/api/admin/staff/${other._id}`).set(auth).send({ adminRole: null });

    expect([created.status, promoted.status]).toEqual([403, 403]);
    expect(await User.countDocuments({ email: "x@example.com" })).toBe(0);
    expect(String((await User.findById(other._id)).adminRole)).toBe(String(role._id));
  });

  it("is refused by every admin route in the app", async () => {
    // Routes are read from the routers themselves, so a new admin route is covered automatically.
    const appSource = readFileSync(new URL("../app.js", import.meta.url), "utf8");
    const files = Object.fromEntries([...appSource.matchAll(/import (\w+) from "\.\/routes\/(\w+)\.js"/g)].map((m) => [m[1], m[2]]));
    const routes = [];
    for (const [, mount, name] of appSource.matchAll(/^app\.use\("([^"]+)", (\w+Routes)\);/gm)) {
      const { default: router } = await import(`../routes/${files[name]}.js`);
      const guardedRouter = router.stack.some((l) => !l.route && l.handle === adminMiddleware);
      for (const { route } of router.stack.filter((l) => l.route)) {
        for (const method of Object.keys(route.methods)) {
          const handlers = route.stack.map((l) => l.handle);
          if (!guardedRouter && !handlers.includes(adminMiddleware)) continue;
          if (!guardedRouter) expect(handlers.indexOf(authMiddleware)).toBeLessThan(handlers.indexOf(adminMiddleware));
          routes.push({ method, path: mount + route.path.replace(/:\w+/g, "6b339b0a9a4b5414b52583a7") });
        }
      }
    }
    expect(routes.length).toBeGreaterThan(150);

    const auth = `Bearer ${signToken(await staffWithMissingRole())}`;
    const notRefused = [];
    for (const { method, path } of routes) {
      const res = await request(app)[method](path).set("Authorization", auth);
      if (res.status !== 403 || res.body.message !== REFUSAL) notRefused.push(`${method} ${path} ${res.status}`);
    }
    expect(notRefused).toEqual([]);
  }, 60000);
});

describe("Admin API: a database error never grants access", () => {
  it("refuses when loading the role fails", async () => {
    const role = await Role.create({ name: "Any", permissions: ["roles"] });
    const staff = await createUser({ role: "admin", adminRole: role._id });
    const spy = vi.spyOn(Role, "find").mockImplementation(() => {
      throw new Error("db down: secret-host");
    });

    const res = await get("/api/roles", staff);

    expect(spy).toHaveBeenCalled();
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toContain("secret-host");
  });

  it("refuses when the stored role value cannot be read back", async () => {
    const broken = await staffWithMissingRole();
    const realFindById = User.findById.bind(User);
    let calls = 0;
    vi.spyOn(User, "findById").mockImplementation((...args) => {
      calls += 1;
      if (calls > 1) throw new Error("db down: secret-host");
      return realFindById(...args);
    });

    const res = await get(FULL_ADMIN_ONLY[0], broken);

    expect(calls).toBe(2);
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toContain("secret-host");
  });
});

describe("Sign-in: a staff account with a missing or invalid role", () => {
  const password = async () => ({ password: await bcrypt.hash(PASSWORD, 4) });

  it.each(BROKEN_VALUES)("password login gives 403 and no token when adminRole is %s", async (_label, value) => {
    const res = await login(await adminWithRawRole(value(), await password()));

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ success: false, message: REFUSAL });
  });

  it("a wrong password still gives the usual 401, revealing nothing about the role", async () => {
    const res = await login(await staffWithMissingRole(await password()), "wrong-password");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, message: "Invalid email or password" });
  });

  it("password login issues no token when loading the role fails", async () => {
    const role = await Role.create({ name: "Any", permissions: ["roles"] });
    const staff = await createUser({ role: "admin", adminRole: role._id, ...(await password()) });
    vi.spyOn(Role, "find").mockImplementation(() => {
      throw new Error("db down: secret-host");
    });

    const res = await login(staff);

    expect(res.status).toBe(500);
    expect(res.body.token).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain("secret-host");
  });

  it.each(BROKEN_VALUES)("Google sign-in gives 403 and no token when adminRole is %s", async (_label, value) => {
    const user = await adminWithRawRole(value(), { googleId: "g-1" });
    verifyIdToken.mockResolvedValue({ getPayload: () => ({ sub: "g-1", email: user.email, email_verified: true }) });

    const res = await request(app).post("/api/auth/google").send({ credential: "x" });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ success: false, message: REFUSAL });
  });
});

describe("Unchanged access", () => {
  const google = async (user) => {
    verifyIdToken.mockResolvedValue({ getPayload: () => ({ sub: user.googleId, email: user.email, email_verified: true }) });
    return request(app).post("/api/auth/google").send({ credential: "x" });
  };

  it.each([
    ["null", null],
    ["absent", undefined],
  ])("a Full Admin whose adminRole is %s keeps full access and can sign in", async (_label, value) => {
    const admin = await adminWithRawRole(value, { googleId: "g-full", password: await bcrypt.hash(PASSWORD, 4) });

    for (const path of [...FULL_ADMIN_ONLY, "/api/roles"]) expect((await get(path, admin)).status).toBe(200);
    const res = await login(admin);
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.adminRole).toBeNull();
    expect((await google(admin)).body.token).toBeTruthy();
  });

  it("staff with a valid role keep exactly their own sections and can sign in", async () => {
    const role = await Role.create({ name: "Roles only", permissions: ["roles"] });
    const staff = await createUser({ role: "admin", adminRole: role._id, googleId: "g-staff", password: await bcrypt.hash(PASSWORD, 4) });

    expect((await get("/api/roles", staff)).status).toBe(200);
    expect((await get("/api/admin/staff", staff)).body.message).toBe("Access denied for this section.");
    expect((await get(FULL_ADMIN_ONLY[0], staff)).body.message).toBe("Access denied. Full Admin only.");
    const res = await login(staff);
    expect(res.status).toBe(200);
    expect(res.body.user.adminRole).toMatchObject({ name: "Roles only", permissions: ["roles"] });
    expect((await google(staff)).body.token).toBeTruthy();
  });

  it("customers keep their account pages and stay out of the admin API", async () => {
    const customer = await createUser({ role: "user", googleId: "g-cust", password: await bcrypt.hash(PASSWORD, 4) });

    expect((await get("/api/auth/profile", customer)).status).toBe(200);
    expect((await get("/api/roles", customer)).body.message).toBe("Access denied. Admins only.");
    expect((await login(customer)).status).toBe(200);
    expect((await google(customer)).body.token).toBeTruthy();
  });
});

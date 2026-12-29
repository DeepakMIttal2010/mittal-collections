// Rate limits for POST /api/contact, with the REAL limits on (DISABLE_AUTH_RATE_LIMIT is not set).
import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import fs from "node:fs";

delete process.env.DISABLE_AUTH_RATE_LIMIT;

import "./setup.js";
const { default: app } = await import("../app.js");
const { default: ContactMessage } = await import("../models/ContactMessage.js");
const { CONTACT_HOURLY_LIMIT, createContactHourlyLimiter } = await import("../middleware/contactLimiter.js");
const { emailTriggerLimiter } = await import("../middleware/emailTriggerLimiter.js");

const good = (i) => ({ name: `Visitor ${i}`, email: `v${i}@example.com`, mobile: "9876543210", subject: "General Inquiry", message: `Question number ${i}` });

describe("existing per-minute protection is preserved", () => {
  it("15 submissions in a minute are accepted, the 16th is rejected with 429 and nothing extra is stored", async () => {
    for (let i = 1; i <= 15; i++) {
      const r = await request(app).post("/api/contact").send(good(i));
      expect(r.status, `request ${i}`).toBe(201);
    }
    const r16 = await request(app).post("/api/contact").send(good(16));
    expect(r16.status).toBe(429);
    expect(r16.body.success).toBe(false);
    expect(await ContactMessage.countDocuments()).toBe(15);
  });
});

describe("new hourly cap", () => {
  it("the production threshold is 30 per hour per IP", () => {
    expect(CONTACT_HOURLY_LIMIT).toBe(30);
  });

  it("on the real route the 31st request in an hour gets 429; another visitor and the admin routes are not affected", async () => {
    const from = (ip) => `${ip}, 10.0.0.1`; // the app trusts two proxy hops
    const send = (ip, i) => request(app).post("/api/contact").set("X-Forwarded-For", from(ip)).send(good(i));
    for (let i = 1; i <= 30; i++) {
      if (i % 15 === 1) emailTriggerLimiter.resetKey("203.0.113.9"); // a new minute
      expect((await send("203.0.113.9", i)).status, `request ${i}`).toBe(201);
    }
    emailTriggerLimiter.resetKey("203.0.113.9");
    const r31 = await send("203.0.113.9", 31);
    expect(r31.status).toBe(429);
    expect(r31.body.message).toMatch(/too many messages/i); // the hourly limiter, not the per-minute one
    expect(await ContactMessage.countDocuments()).toBe(30);
    expect((await send("203.0.113.10", 32)).status).toBe(201);
    expect((await request(app).get("/api/contact/admin").set("X-Forwarded-For", from("203.0.113.9"))).status).toBe(401);
  });

  it("the hourly limiter blocks after its limit and lets earlier requests through (small limit, same code path)", async () => {
    const mini = express();
    mini.use(express.json());
    mini.post("/c", createContactHourlyLimiter({ limit: 3 }), (req, res) => res.status(201).json({ success: true }));
    for (let i = 0; i < 3; i++) expect((await request(mini).post("/c").send({})).status).toBe(201);
    const blocked = await request(mini).post("/c").send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ success: false });
    expect(blocked.body.message).toMatch(/too many/i);
  });

  it("the hourly limiter is mounted on the public POST route, after the per-minute one, and never on the admin routes", () => {
    const src = fs.readFileSync(new URL("../routes/contactRoutes.js", import.meta.url), "utf8");
    expect(src).toMatch(/router\.post\(\s*"\/",\s*emailTriggerLimiter,\s*contactHourlyLimiter,\s*submitMessage\s*\)/);
    expect(src).not.toMatch(/contactHourlyLimiter[^\n]*(getMessages|markAsRead|deleteMessage)/);
  });

  it("is disabled by the same CI switch as the other limiters", () => {
    const src = fs.readFileSync(new URL("../middleware/contactLimiter.js", import.meta.url), "utf8");
    expect(src).toContain('process.env.DISABLE_AUTH_RATE_LIMIT === "true"');
  });
});

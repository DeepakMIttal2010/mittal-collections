import { describe, it, expect, vi } from "vitest";
import request from "supertest";

// Real limits on (no DISABLE_AUTH_RATE_LIMIT here), mail mocked out.
vi.mock("../config/mailer.js", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  parseEmailList: (v) => String(v || "").split(",").filter(Boolean),
}));

import "./setup.js";
import app from "../app.js";
import BusinessEnquiry from "../models/BusinessEnquiry.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";

let n = 0;
const body = () => {
  n += 1;
  return {
    requestId: `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    startedAt: Date.now() - 20000,
    website: "",
    name: "Test Person",
    mobile: "9876543210",
    businessName: "Test Biz",
    city: "Agra",
    state: "Uttar Pradesh",
    businessCategory: "Footwear",
    enquiryType: "SELLER",
    description: "Test enquiry body.",
    consent: true,
  };
};

// app.js trusts 2 proxy hops (Cloudflare + Render), so the real client is the
// second-to-last X-Forwarded-For entry; anything further left is spoofable.
const send = (client, spoofPrefix = "") =>
  request(app)
    .post("/api/business-enquiries")
    .set("User-Agent", UA)
    .set("X-Forwarded-For", `${spoofPrefix}${client}, 10.0.0.1`)
    .send(body());

describe("business enquiry rate limit", () => {
  it("allows 10 submissions per hour from one network and blocks the 11th with 429", async () => {
    const ip = "203.0.113.10";
    for (let i = 0; i < 10; i += 1) {
      const res = await send(ip);
      expect(res.status).toBe(201);
    }
    const blocked = await send(ip);
    expect(blocked.status).toBe(429);
    expect(await BusinessEnquiry.countDocuments()).toBe(10);
  });

  it("does not let one blocked network affect a different one", async () => {
    const res = await send("203.0.113.77");
    expect(res.status).toBe(201);
  });

  it("ignores a spoofed extra X-Forwarded-For hop (cannot reset its own bucket)", async () => {
    const res = await send("203.0.113.10", `9.9.9.${Math.floor(Math.random() * 200)}, `);
    expect(res.status).toBe(429);
  });
});

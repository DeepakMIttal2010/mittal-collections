import { describe, it, expect } from "vitest";
import request from "supertest";

import "./setup.js";
import app from "../app.js";
import AcVisit from "../models/AcVisit.js";
import CsVisit from "../models/CsVisit.js";
import PageVisit from "../models/PageVisit.js";
import Role from "../models/Role.js";
import { createUser, signToken } from "./helpers.js";

// Separate visit log for the Accounting Services pages. It must never touch the shop's
// PageVisit or the CS log, store IP/city/user id, keep only allow-listed campaign
// tags, and be readable by nobody but a Full Admin (enforced on the server).

const REAL_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 11; moto g power) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36";
const LIGHTHOUSE_UA = `${MOBILE_UA} Chrome-Lighthouse`;
const VID = "11111111-aaaa-4bbb-8ccc-222222222222";

const post = (body, ua = REAL_UA) =>
  request(app).post("/api/ac-visits/visit").set("User-Agent", ua).send(body);

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

describe("POST /api/ac-visits/visit", () => {
  it("records a real visit in its own collection, not the shop's or CS", async () => {
    const res = await post({ path: "/accounting-services", visitorId: VID }, MOBILE_UA);

    expect(res.status).toBe(201);
    const docs = await AcVisit.find({});
    expect(docs).toHaveLength(1);
    expect(docs[0].path).toBe("/accounting-services");
    expect(docs[0].visitorId).toBe(VID);
    expect(docs[0].device).toBe("Mobile");
    expect(await PageVisit.countDocuments({})).toBe(0);
    expect(await CsVisit.countDocuments({})).toBe(0);
  });

  it("stores no IP address, city, user id, email or mobile", async () => {
    await post({ path: "/accounting-services", visitorId: VID, email: "a@b.com", mobile: "9999999999", userId: "u1", ip: "1.2.3.4", city: "Delhi" });

    const doc = (await AcVisit.find({}).lean())[0];
    const keys = Object.keys(doc);
    for (const forbidden of ["ip", "ipAddress", "city", "region", "user", "userId", "email", "mobile", "name"]) {
      expect(keys).not.toContain(forbidden);
    }
    expect(JSON.stringify(doc)).not.toMatch(/a@b\.com|9999999999|1\.2\.3\.4|Delhi/);
  });

  it("accepts the English and Hindi pages and a trailing slash, normalising it", async () => {
    await post({ path: "/accounting-services", visitorId: VID });
    await post({ path: "/hi/accounting-services", visitorId: VID });
    await post({ path: "/accounting-services/", visitorId: VID });
    await post({ path: "/hi/accounting-services/", visitorId: VID });

    const paths = (await AcVisit.find({}).sort({ createdAt: 1 })).map((d) => d.path);
    expect(paths).toEqual(["/accounting-services", "/hi/accounting-services", "/accounting-services", "/hi/accounting-services"]);
  });

  it("rejects paths outside Accounting Services (shop, CS, IT Services), junk characters and query strings", async () => {
    for (const path of ["/", "/cart", "/cs-geetika-mittal", "/it-services", "/hi/it-services", "/accounting-servicesx", "/accounting-services/extra", "/accounting-services?utm_source=x", "/accounting-services/../admin", "/accounting-services/<script>", "/hi/hi/accounting-services", "x".repeat(300), undefined, { $ne: 1 }]) {
      const res = await post({ path, visitorId: VID });
      expect(res.status, String(path)).toBe(400);
    }
    expect(await AcVisit.countDocuments({})).toBe(0);
  });

  it("rejects a missing or malformed visitor id", async () => {
    for (const visitorId of [undefined, "", "short", "x".repeat(80), "has space in it!!", { $ne: 1 }]) {
      const res = await post({ path: "/accounting-services", visitorId });
      expect(res.status).toBe(400);
    }
    expect(await AcVisit.countDocuments({})).toBe(0);
  });

  it("silently drops bots and tool traffic", async () => {
    const res = await post({ path: "/accounting-services", visitorId: VID }, LIGHTHOUSE_UA);
    expect(res.status).toBe(201);
    const bot = await post({ path: "/accounting-services", visitorId: VID }, "Googlebot/2.1 (+http://www.google.com/bot.html)");
    expect(bot.status).toBe(201);
    expect(await AcVisit.countDocuments({})).toBe(0);
  });

  it("marks a visit as a session entry only when the client says so", async () => {
    await post({ path: "/accounting-services", visitorId: VID, entry: true });
    await post({ path: "/hi/accounting-services", visitorId: VID });
    await post({ path: "/hi/accounting-services", visitorId: VID, entry: "yes" });

    const flags = (await AcVisit.find({}).sort({ createdAt: 1 })).map((d) => d.entry);
    expect(flags).toEqual([true, false, false]);
  });

  it("keeps only the referrer host, and nothing for the site itself or junk", async () => {
    await post({ path: "/accounting-services", visitorId: VID, referrer: "https://www.google.com/search?q=web+developer&x=secret" });
    await post({ path: "/accounting-services", visitorId: VID, referrer: "https://www.mittalcollections.com/about" });
    await post({ path: "/accounting-services", visitorId: VID, referrer: "not a url" });
    await post({ path: "/accounting-services", visitorId: VID, referrer: "javascript:alert(1)" });
    await post({ path: "/accounting-services", visitorId: VID, referrer: { $gt: "" } });

    const refs = (await AcVisit.find({}).sort({ createdAt: 1 })).map((d) => d.referrer);
    expect(refs).toEqual(["www.google.com", "", "", "", ""]);
    expect(JSON.stringify(await AcVisit.find({}).lean())).not.toContain("secret");
  });

  describe("campaign tags (utm_source / utm_medium / utm_campaign)", () => {
    const tags = (doc) => [doc.utmSource, doc.utmMedium, doc.utmCampaign];

    it("stores the three tags on a session entry, lowercased", async () => {
      await post({ path: "/accounting-services", visitorId: VID, entry: true, utmSource: "WhatsApp", utmMedium: "outreach", utmCampaign: "Small-Business" });
      expect(tags((await AcVisit.find({}).lean())[0])).toEqual(["whatsapp", "outreach", "small-business"]);
    });

    it("ignores the tags on a non-entry page view", async () => {
      await post({ path: "/accounting-services", visitorId: VID, entry: false, utmSource: "whatsapp", utmMedium: "outreach", utmCampaign: "startup" });
      expect(tags((await AcVisit.find({}).lean())[0])).toEqual(["", "", ""]);
    });

    it("drops anything outside [a-z0-9_-] or longer than 40 characters", async () => {
      const bad = ["john doe", "a@b.com", "x.y", "<script>", "a/b", "9971678662 call me?", "x".repeat(41), "", "   ", "सेवा", "a=b&c=d"];
      for (const value of bad) {
        await post({ path: "/accounting-services", visitorId: VID, entry: true, utmSource: value, utmMedium: value, utmCampaign: value });
      }
      const docs = await AcVisit.find({}).lean();
      expect(docs).toHaveLength(bad.length);
      for (const d of docs) expect(tags(d)).toEqual(["", "", ""]);
    });

    it("accepts exactly 40 characters, underscores and digits", async () => {
      const forty = "a".repeat(40);
      await post({ path: "/accounting-services", visitorId: VID, entry: true, utmSource: forty, utmMedium: "e_mail", utmCampaign: "q4-2026" });
      expect(tags((await AcVisit.find({}).lean())[0])).toEqual([forty, "e_mail", "q4-2026"]);
    });

    it("never stores non-string values or arbitrary extra query parameters", async () => {
      await post({ path: "/accounting-services", visitorId: VID, entry: true, utmSource: { $ne: "" }, utmMedium: ["a"], utmCampaign: 42, utmContent: "x", utm_term: "y", gclid: "abc", fbclid: "def", phone: "9999999999" });
      const doc = (await AcVisit.find({}).lean())[0];
      expect(tags(doc)).toEqual(["", "", ""]);
      for (const extra of ["utmContent", "utm_term", "gclid", "fbclid", "phone"]) expect(Object.keys(doc)).not.toContain(extra);
    });
  });
});

describe("GET /api/ac-visits/report", () => {
  const seed = async () => {
    await AcVisit.create([
      { path: "/accounting-services", visitorId: "visitor-aaaa-0001", device: "Mobile", country: "IN", referrer: "", entry: true, utmSource: "whatsapp", utmMedium: "outreach", utmCampaign: "small-business", createdAt: daysAgo(1) },
      { path: "/hi/accounting-services", visitorId: "visitor-aaaa-0001", device: "Mobile", country: "IN", referrer: "", entry: false, createdAt: daysAgo(1) },
      { path: "/accounting-services", visitorId: "visitor-bbbb-0002", device: "Desktop", country: "US", referrer: "www.linkedin.com", entry: true, utmSource: "linkedin", utmMedium: "outreach", utmCampaign: "overseas", createdAt: daysAgo(2) },
      { path: "/accounting-services", visitorId: "visitor-cccc-0003", device: "Desktop", country: "IN", referrer: "www.google.com", entry: true, createdAt: daysAgo(40) },
    ]);
  };
  const get = (token, query = "") => {
    const r = request(app).get(`/api/ac-visits/report${query}`);
    return token ? r.set("Authorization", `Bearer ${token}`) : r;
  };

  it("is refused for anonymous visitors, customers and restricted staff (server-side)", async () => {
    await seed();
    const customer = await createUser({ role: "user" });
    const role = await Role.create({ name: "Catalog Staff", permissions: ["reports"] });
    const staff = await createUser({ role: "admin", adminRole: role._id });

    expect((await get(null)).status).toBe(401);
    expect((await get("not-a-real-token")).status).toBe(401);
    const asCustomer = await get(signToken(customer));
    expect(asCustomer.status).toBe(403);
    const asStaff = await get(signToken(staff));
    expect(asStaff.status).toBe(403);
    // nothing leaks in the refusal bodies
    expect(JSON.stringify([asCustomer.body, asStaff.body])).not.toMatch(/visitor-|totals|byCampaign/);
  });

  it("gives a Full Admin the totals, pages, days, devices, countries, referrers and campaigns (default 30 days)", async () => {
    await seed();
    const admin = await createUser({ role: "admin" });

    const res = await get(signToken(admin));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.totals).toEqual({ pageViews: 3, visits: 2, uniqueVisitors: 2 });
    const byPage = Object.fromEntries(res.body.byPage.map((p) => [p.path, p]));
    expect(byPage["/accounting-services"]).toMatchObject({ views: 2, visitors: 2 });
    expect(byPage["/hi/accounting-services"]).toMatchObject({ views: 1, visitors: 1 });
    expect(res.body.byDevice).toEqual(expect.arrayContaining([{ device: "Mobile", visitors: 1 }, { device: "Desktop", visitors: 1 }]));
    expect(res.body.byCountry).toEqual(expect.arrayContaining([{ country: "IN", visitors: 1 }, { country: "US", visitors: 1 }]));
    expect(res.body.byReferrer).toEqual(expect.arrayContaining([{ referrer: "www.linkedin.com", visitors: 1 }, { referrer: "(direct)", visitors: 1 }]));
    expect(res.body.byCampaign).toEqual(
      expect.arrayContaining([
        { source: "whatsapp", medium: "outreach", campaign: "small-business", visits: 1, visitors: 1 },
        { source: "linkedin", medium: "outreach", campaign: "overseas", visits: 1, visitors: 1 },
      ]),
    );
    expect(res.body.byCampaign).toHaveLength(2);
    expect(res.body.byDay.reduce((n, d) => n + d.pageViews, 0)).toBe(3);
    expect(res.body.recent).toHaveLength(3);
    expect(res.body.recent.find((r) => r.campaign === "small-business")).toBeTruthy();
    // the raw visitor id is never returned, only a short tag
    expect(JSON.stringify(res.body)).not.toContain("visitor-aaaa-0001");
  });

  it("groups visits with no campaign tags as (none)", async () => {
    await AcVisit.create({ path: "/accounting-services", visitorId: "visitor-dddd-0004", entry: true, createdAt: daysAgo(1) });
    const admin = await createUser({ role: "admin" });
    const res = await get(signToken(admin));
    expect(res.body.byCampaign).toEqual([{ source: "(none)", medium: "(none)", campaign: "(none)", visits: 1, visitors: 1 }]);
  });

  it("honours a date range and rejects bad dates", async () => {
    await seed();
    const admin = await createUser({ role: "admin" });
    const token = signToken(admin);

    const wide = await get(token, `?from=${daysAgo(60).toISOString()}&to=${new Date().toISOString()}`);
    expect(wide.body.totals).toEqual({ pageViews: 4, visits: 3, uniqueVisitors: 3 });

    expect((await get(token, "?from=not-a-date")).status).toBe(400);
    // an injected operator object must never reach the query: either refused or ignored
    const injected = await get(token, "?from[$gt]=1");
    expect([200, 400]).toContain(injected.status);
    if (injected.status === 200) expect(injected.body.totals.pageViews).toBe(3);
  });

  it("an empty log gives zeros, and the visit POST is not usable to read data", async () => {
    const admin = await createUser({ role: "admin" });
    const res = await get(signToken(admin));
    expect(res.body.totals).toEqual({ pageViews: 0, visits: 0, uniqueVisitors: 0 });
    expect(res.body.byCampaign).toEqual([]);
    const anon = await request(app).get("/api/ac-visits/visit");
    expect([404, 405]).toContain(anon.status);
  });
});

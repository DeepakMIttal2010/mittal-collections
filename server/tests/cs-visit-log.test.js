import { describe, it, expect } from "vitest";
import request from "supertest";

import "./setup.js";
import app from "../app.js";
import CsVisit from "../models/CsVisit.js";
import PageVisit from "../models/PageVisit.js";
import Role from "../models/Role.js";
import { createUser, signToken } from "./helpers.js";

// Separate visit log for the CS Geetika Mittal profile site. It must never
// touch the shop's PageVisit data, store IP/city, or be readable by anyone but
// a Full Admin.

const REAL_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 11; moto g power) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36";
const LIGHTHOUSE_UA = `${MOBILE_UA} Chrome-Lighthouse`;
const VID = "11111111-aaaa-4bbb-8ccc-222222222222";

const post = (body, ua = REAL_UA) =>
  request(app).post("/api/cs-visits/visit").set("User-Agent", ua).send(body);

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

describe("POST /api/cs-visits/visit", () => {
  it("records a real visit in its own collection, not the shop's", async () => {
    const res = await post({ path: "/cs-geetika-mittal", visitorId: VID }, MOBILE_UA);

    expect(res.status).toBe(201);
    const docs = await CsVisit.find({});
    expect(docs).toHaveLength(1);
    expect(docs[0].path).toBe("/cs-geetika-mittal");
    expect(docs[0].visitorId).toBe(VID);
    expect(docs[0].device).toBe("Mobile");
    expect(await PageVisit.countDocuments({})).toBe(0);
  });

  it("stores no IP address and no city", async () => {
    await post({ path: "/cs-geetika-mittal", visitorId: VID });

    const doc = (await CsVisit.find({}).lean())[0];
    const keys = Object.keys(doc);
    for (const forbidden of ["ip", "ipAddress", "city", "region", "user", "userId"]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it("accepts the contact page and a trailing slash, normalising it", async () => {
    await post({ path: "/cs-geetika-mittal/contact", visitorId: VID });
    await post({ path: "/cs-geetika-mittal/", visitorId: VID });

    const paths = (await CsVisit.find({}).sort({ createdAt: 1 })).map((d) => d.path);
    expect(paths).toEqual(["/cs-geetika-mittal/contact", "/cs-geetika-mittal"]);
  });

  it("rejects paths outside the CS site, junk characters and query strings", async () => {
    for (const path of ["/", "/cart", "/cs-geetika-mittalx", "/cs-geetika-mittal?x=1", "/cs-geetika-mittal/../admin", "/cs-geetika-mittal/<script>", "x".repeat(300)]) {
      const res = await post({ path, visitorId: VID });
      expect(res.status, path).toBe(400);
    }
    expect(await CsVisit.countDocuments({})).toBe(0);
  });

  it("rejects a missing or malformed visitor id", async () => {
    for (const visitorId of [undefined, "", "short", "x".repeat(80), "has space in it!!", { $ne: 1 }]) {
      const res = await post({ path: "/cs-geetika-mittal", visitorId });
      expect(res.status).toBe(400);
    }
    expect(await CsVisit.countDocuments({})).toBe(0);
  });

  it("silently drops bots and tool traffic", async () => {
    const res = await post({ path: "/cs-geetika-mittal", visitorId: VID }, LIGHTHOUSE_UA);
    expect(res.status).toBe(201);
    const bot = await post({ path: "/cs-geetika-mittal", visitorId: VID }, "Googlebot/2.1 (+http://www.google.com/bot.html)");
    expect(bot.status).toBe(201);
    expect(await CsVisit.countDocuments({})).toBe(0);
  });

  it("marks a visit as a session entry only when the client says so", async () => {
    await post({ path: "/cs-geetika-mittal", visitorId: VID, entry: true });
    await post({ path: "/cs-geetika-mittal/contact", visitorId: VID });
    await post({ path: "/cs-geetika-mittal/contact", visitorId: VID, entry: "yes" });

    const flags = (await CsVisit.find({}).sort({ createdAt: 1 })).map((d) => d.entry);
    expect(flags).toEqual([true, false, false]);
  });

  it("keeps only the referrer host, and nothing for the site itself or junk", async () => {
    await post({ path: "/cs-geetika-mittal", visitorId: VID, referrer: "https://www.google.com/search?q=cs+geetika&x=secret" });
    await post({ path: "/cs-geetika-mittal", visitorId: VID, referrer: "https://www.mittalcollections.com/about" });
    await post({ path: "/cs-geetika-mittal", visitorId: VID, referrer: "not a url" });
    await post({ path: "/cs-geetika-mittal", visitorId: VID, referrer: "javascript:alert(1)" });
    await post({ path: "/cs-geetika-mittal", visitorId: VID, referrer: { $gt: "" } });

    const refs = (await CsVisit.find({}).sort({ createdAt: 1 })).map((d) => d.referrer);
    expect(refs).toEqual(["www.google.com", "", "", "", ""]);
  });
});

describe("GET /api/cs-visits/report", () => {
  const seed = async () => {
    await CsVisit.create([
      { path: "/cs-geetika-mittal", visitorId: "visitor-aaaa-0001", device: "Mobile", country: "IN", referrer: "www.google.com", entry: true, createdAt: daysAgo(1) },
      { path: "/cs-geetika-mittal/contact", visitorId: "visitor-aaaa-0001", device: "Mobile", country: "IN", referrer: "", entry: false, createdAt: daysAgo(1) },
      { path: "/cs-geetika-mittal", visitorId: "visitor-bbbb-0002", device: "Desktop", country: "IN", referrer: "", entry: true, createdAt: daysAgo(2) },
      { path: "/cs-geetika-mittal", visitorId: "visitor-cccc-0003", device: "Desktop", country: "US", referrer: "www.google.com", entry: true, createdAt: daysAgo(40) },
    ]);
  };
  const get = (token, query = "") => {
    const r = request(app).get(`/api/cs-visits/report${query}`);
    return token ? r.set("Authorization", `Bearer ${token}`) : r;
  };

  it("is refused for anonymous visitors, customers and restricted staff", async () => {
    await seed();
    const customer = await createUser({ role: "user" });
    const role = await Role.create({ name: "Catalog Staff", permissions: ["reports"] });
    const staff = await createUser({ role: "admin", adminRole: role._id });

    expect((await get(null)).status).toBe(401);
    expect((await get(signToken(customer))).status).toBe(403);
    expect((await get(signToken(staff))).status).toBe(403);
  });

  it("gives a Full Admin the totals, pages, days, devices, countries and referrers (default 30 days)", async () => {
    await seed();
    const admin = await createUser({ role: "admin" });

    const res = await get(signToken(admin));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.totals).toEqual({ pageViews: 3, visits: 2, uniqueVisitors: 2 });
    const byPage = Object.fromEntries(res.body.byPage.map((p) => [p.path, p]));
    expect(byPage["/cs-geetika-mittal"]).toMatchObject({ views: 2, visitors: 2 });
    expect(byPage["/cs-geetika-mittal/contact"]).toMatchObject({ views: 1, visitors: 1 });
    expect(res.body.byDevice).toEqual(expect.arrayContaining([{ device: "Mobile", visitors: 1 }, { device: "Desktop", visitors: 1 }]));
    expect(res.body.byCountry).toEqual([{ country: "IN", visitors: 2 }]);
    expect(res.body.byReferrer).toEqual(expect.arrayContaining([{ referrer: "www.google.com", visitors: 1 }, { referrer: "(direct)", visitors: 1 }]));
    expect(res.body.byDay.reduce((n, d) => n + d.pageViews, 0)).toBe(3);
    expect(res.body.recent).toHaveLength(3);
    // the raw visitor id is never returned, only a short tag
    expect(JSON.stringify(res.body)).not.toContain("visitor-aaaa-0001");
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
});

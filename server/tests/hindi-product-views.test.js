import { describe, it, expect } from "vitest";
import request from "supertest";

import "./setup.js";
import app from "../app.js";
import PageVisit from "../models/PageVisit.js";
import { createUser, signToken, createProduct } from "./helpers.js";

// Merchandising audit 2026-11-28, Phase 0: product views on the Hindi site
// (/hi/product/:id/:slug) were left out of every product-view count, which
// only matched paths starting "/product/". They now count the same as an
// English view of the same product.

const hiPath = (product) => `/hi/product/${product._id}/some-slug`;
const enPath = (product) => `/product/${product._id}/some-slug`;

describe("Hindi product views are counted", () => {
  it("H1 the public view-count badge counts a Hindi view", async () => {
    const product = await createProduct();
    await PageVisit.create({ path: hiPath(product), visitorId: "hi-visitor" });
    await PageVisit.create({ path: enPath(product), visitorId: "en-visitor" });
    const res = await request(app).get(`/api/analytics/product-views/${product._id}`);
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
  });

  it("H2 the admin engagement report puts Hindi views under the same product", async () => {
    const admin = await createUser({ role: "admin" });
    const product = await createProduct({ name: "Bilingual Product" });
    await PageVisit.create({ path: hiPath(product), visitorId: "v1" });
    await PageVisit.create({ path: `/hi/product/${product._id}`, visitorId: "v1" });
    await PageVisit.create({ path: enPath(product), visitorId: "v2" });
    const res = await request(app).get("/api/admin/product-engagement").set("Authorization", `Bearer ${signToken(admin)}`);
    expect(res.status).toBe(200);
    const row = res.body.engagement.find((e) => e.productId === String(product._id));
    expect(row.views).toBe(3);
    expect(row.uniqueViewers).toBe(2);
  });

  it("H3 the admin 'who viewed' list includes a Hindi-only viewer", async () => {
    const admin = await createUser({ role: "admin" });
    const customer = await createUser({ name: "Hindi Shopper" });
    const product = await createProduct();
    await PageVisit.create({ path: hiPath(product), visitorId: "v-hi", user: customer._id });
    const res = await request(app)
      .get(`/api/admin/product-engagement/${product._id}/view-users`)
      .set("Authorization", `Bearer ${signToken(admin)}`);
    expect(res.status).toBe(200);
    expect(res.body.users.map((u) => u.name)).toEqual(["Hindi Shopper"]);
  });

  it("H4 a customer who only viewed Hindi product pages shows as having viewed a product", async () => {
    const admin = await createUser({ role: "admin" });
    const customer = await createUser();
    const product = await createProduct();
    await PageVisit.create({ path: hiPath(product), visitorId: "v-hi", user: customer._id });
    const res = await request(app).get(`/api/admin/customers/${customer._id}`).set("Authorization", `Bearer ${signToken(admin)}`);
    expect(res.status).toBe(200);
    expect(res.body.viewedAnyProduct).toBe(true);
  });

  it("H5 guard: Hindi non-product pages are not counted as product views", async () => {
    const admin = await createUser({ role: "admin" });
    const product = await createProduct();
    await PageVisit.create({ path: "/hi/category/bedsheets", visitorId: "v1" });
    await PageVisit.create({ path: "/hi", visitorId: "v1" });
    const badge = await request(app).get(`/api/analytics/product-views/${product._id}`);
    expect(badge.body.count).toBe(0);
    const report = await request(app).get("/api/admin/product-engagement").set("Authorization", `Bearer ${signToken(admin)}`);
    const row = report.body.engagement.find((e) => e.productId === String(product._id));
    expect(row.views || 0).toBe(0);
  });
});

import { describe, it, expect } from "vitest";
import request from "supertest";

import "./setup.js";
import app from "../app.js";
import Product from "../models/Product.js";
import { createCategory, createProduct } from "./helpers.js";

// PDP audit 2026-12-02, PR-1 (PDP-01 + PDP-03, owner-approved option b).
// "You may also like" loaded the whole category (484 KB for Bedsheets, ~63
// cards, newest first, no relevance). GET /products/:id/related now returns
// at most 8 products from the same category, in stock, ranked:
//   1. same size (for a sized product, any of its sizes)
//   2. price within ±30% of this product
//   3. same pattern or colour
//   4. newest first
// It never pads with other categories. Recently Viewed gets one call,
// GET /products/batch?ids=..., instead of one request per product.
// Both return the same card shape as the listing API (Compare reads
// fabric/gsm/description from it), with real review stats.

const DAY = 24 * 60 * 60 * 1000;
const at = (daysAgo) => new Date(Date.now() - daysAgo * DAY);

// createdAt is set after create so "newest" is deterministic.
const make = async (overrides = {}, daysAgo = 10) => {
  const p = await createProduct({ stock: 5, size: "King", pattern: "", color: "", ...overrides });
  await Product.collection.updateOne({ _id: p._id }, { $set: { createdAt: at(daysAgo) } });
  return p;
};

const related = (id) => request(app).get(`/api/products/${id}/related`);
const names = (res) => res.body.products.map((p) => p.name);

describe("GET /api/products/:id/related", () => {
  it("R1 only same-category, in-stock, active, online products, never the product itself", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const other = await createCategory({ name: "Curtains" });
    const base = await make({ name: "Base", category: cat._id, price: 1000 });
    await make({ name: "Same Cat", category: cat._id, price: 1000 });
    await make({ name: "Other Cat", category: other._id, price: 1000 });
    await make({ name: "Out Of Stock", category: cat._id, price: 1000, stock: 0 });
    await make({ name: "Inactive", category: cat._id, price: 1000, isActive: false });
    await make({ name: "Offline", category: cat._id, price: 1000, visibility: "offline" });
    const res = await related(base._id);
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(["Same Cat"]);
  });

  it("R2 ranking: same size, then ±30% price, then pattern/colour, then newest", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const base = await make({ name: "Base", category: cat._id, price: 1000, size: "King", pattern: "Floral", color: "Blue" });
    await make({ name: "Single far price", category: cat._id, price: 3000, size: "Single" }, 1);
    await make({ name: "Single in band", category: cat._id, price: 1200, size: "Single" }, 2);
    await make({ name: "Single in band floral", category: cat._id, price: 1100, size: "Single", pattern: "Floral" }, 3);
    await make({ name: "King far price", category: cat._id, price: 5000, size: "King" }, 4);
    await make({ name: "King in band old", category: cat._id, price: 900, size: "King" }, 9);
    await make({ name: "King in band new", category: cat._id, price: 950, size: "King" }, 5);
    await make({ name: "King in band blue", category: cat._id, price: 1250, size: "King", color: "blue" }, 8);
    const res = await related(base._id);
    expect(names(res)).toEqual([
      "King in band blue",
      "King in band new",
      "King in band old",
      "King far price",
      "Single in band floral",
      "Single in band",
      "Single far price",
    ]);
  });

  it("R3 a sized product matches on any of its sizes", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const base = await make({
      name: "Base",
      category: cat._id,
      price: 1000,
      size: "",
      variants: [
        { size: "Double", price: 1000, stock: 3 },
        { size: "King", price: 1200, stock: 2 },
      ],
    });
    await make({ name: "Single", category: cat._id, price: 1000, size: "Single" }, 1);
    await make({ name: "King one", category: cat._id, price: 5000, size: "King" }, 2);
    const res = await related(base._id);
    expect(names(res)[0]).toBe("King one");
  });

  it("R4 at most 8, and a small category is not padded with other categories", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const small = await createCategory({ name: "Dohars" });
    const base = await make({ name: "Base", category: cat._id, price: 1000 });
    for (let i = 0; i < 12; i++) await make({ name: `B${i}`, category: cat._id, price: 1000 }, i);
    expect((await related(base._id)).body.products).toHaveLength(8);
    const lonely = await make({ name: "Only Dohar", category: small._id, price: 1000 });
    await make({ name: "Second Dohar", category: small._id, price: 1000 });
    const res = await related(lonely._id);
    expect(names(res)).toEqual(["Second Dohar"]);
  });

  it("R5 the card shape: listing fields + real review stats, no cost fields", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const base = await make({ name: "Base", category: cat._id, price: 1000 });
    await make({ name: "Card", category: cat._id, price: 1000, fabric: "Cotton", purchasePrice: 400 });
    const [card] = (await related(base._id)).body.products;
    expect(card).toMatchObject({ name: "Card", fabric: "Cotton", averageRating: 0, totalReviews: 0 });
    expect(card.category).toMatchObject({ name: "Bedsheets" });
    expect(card).not.toHaveProperty("purchasePrice");
  });

  it("R7 a base price of 0 or missing skips the price band; nothing is excluded for it", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const base = await make({ name: "Base", category: cat._id, price: 1000 });
    const old = await make({ name: "Zero old", category: cat._id, price: 1000 }, 9);
    await make({ name: "Newer", category: cat._id, price: 5000 }, 1);
    // Prices can't be 0 through the API; set them directly, as old data might.
    await Product.collection.updateOne({ _id: old._id }, { $set: { price: 0 } });
    await Product.collection.updateOne({ _id: base._id }, { $set: { price: 0 } });
    expect(names(await related(base._id))).toEqual(["Newer", "Zero old"]);
    await Product.collection.updateOne({ _id: base._id }, { $unset: { price: "" } });
    expect(names(await related(base._id))).toEqual(["Newer", "Zero old"]);
  });

  it("R6 bad or unknown ids", async () => {
    expect((await related("not-an-id")).status).toBe(400);
    expect((await related("665f00000000000000000001")).status).toBe(404);
  });
});

describe("GET /api/products/batch", () => {
  it("B1 returns the requested products in the requested order, one call", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const a = await make({ name: "A", category: cat._id });
    const b = await make({ name: "B", category: cat._id, stock: 0 });
    const c = await make({ name: "C", category: cat._id });
    const res = await request(app).get(`/api/products/batch?ids=${c._id},${a._id},${b._id}`);
    expect(res.status).toBe(200);
    // An out-of-stock product still shows, as a single product page would.
    expect(names(res)).toEqual(["C", "A", "B"]);
    expect(res.body.products[0]).toHaveProperty("totalReviews", 0);
  });

  it("B2 skips inactive/offline/unknown and bad ids; at most 10 ids", async () => {
    const cat = await createCategory({ name: "Bedsheets" });
    const ok = await make({ name: "OK", category: cat._id });
    const off = await make({ name: "Off", category: cat._id, visibility: "offline" });
    const gone = await make({ name: "Gone", category: cat._id, isActive: false });
    const res = await request(app).get(`/api/products/batch?ids=${off._id},bad,${gone._id},665f00000000000000000001,${ok._id}`);
    expect(names(res)).toEqual(["OK"]);
    const many = Array.from({ length: 11 }, (_, i) => `665f0000000000000000${String(i).padStart(4, "0")}`).join(",");
    expect((await request(app).get(`/api/products/batch?ids=${many}`)).status).toBe(400);
  });

  it("B3 no ids -> 400 from the batch handler itself (not the /:id id check)", async () => {
    const res = await request(app).get("/api/products/batch");
    expect(res.status).toBe(400);
    // "Invalid ID format" would mean /batch fell through to /:id.
    expect(res.body.message).toBe("ids is required");
  });
});

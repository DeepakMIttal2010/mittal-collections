import { describe, it, expect } from "vitest";
import request from "supertest";

import "./setup.js";
import app from "../app.js";
import Product from "../models/Product.js";
import OfflineSale from "../models/OfflineSale.js";
import Voucher from "../models/Voucher.js";
import { createUser, signToken, createProduct } from "./helpers.js";
import { getLedgerBalances, getSystemLedgerMap, ensureAccountingSeed } from "../utils/accounting.js";
import { reconcileAll } from "../utils/accountingPosting.js";
import { computeRevenue } from "../utils/revenue.js";
import { istDayStart, istDayEnd, istDaysAgoString, istTodayString } from "../utils/istDate.js";
import { toIstDateString } from "../utils/recurringExpenses.js";

const BASE = "/api/admin/pos";
const YESTERDAY = istDaysAgoString(1);

const net = async (key) => {
  const map = await getSystemLedgerMap();
  const rows = await getLedgerBalances(new Date());
  return rows.find((r) => String(r.ledger._id) === String(map.get(key))).netPaise;
};
const trialBalance = async () => (await getLedgerBalances(new Date())).reduce((s, r) => s + r.netPaise, 0);
const live = (kind) => Voucher.find({ "source.kind": kind, voided: false }).lean();

const setup = async () => {
  await ensureAccountingSeed();
  const auth = { Authorization: `Bearer ${signToken(await createUser({ role: "admin" }))}` };
  const product = await createProduct({ price: 2400, purchasePrice: 1415, miscExpenses: 142, stock: 1 });

  const send = (method, url, { items, ...fields }) => {
    const req = request(app)[method](url).set(auth);
    req.field("items", JSON.stringify(items));
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) req.field(k, String(v));
    return req;
  };
  const items = [
    { productId: String(product._id), quantity: 1, unitPrice: 2500, priceOverrideReason: "Agreed udhaar price" },
  ];
  const credit = {
    items,
    paymentMethod: "Credit",
    customerName: "Test Customer",
    customerMobile: "9876543210",
    saleDate: YESTERDAY,
  };
  const sell = (over = {}) => send("post", `${BASE}/sale`, { ...credit, ...over });
  const edit = (id, over = {}) => send("put", `${BASE}/sales/${id}`, { ...credit, ...over });
  const pay = (id, body) => request(app).post(`${BASE}/sales/${id}/payments`).set(auth).send(body);
  const stock = async () => (await Product.findById(product._id)).stock;

  return { auth, product, sell, edit, pay, stock };
};

describe("POS credit (udhaar) sale", () => {
  it("records the sale on the chosen day as a receivable, not as money received", async () => {
    const { sell, stock } = await setup();
    const res = await sell();

    expect(res.status).toBe(201);
    expect(res.body.sale).toMatchObject({ totalAmount: 2500, amountReceived: 0, outstandingAmount: 2500 });
    expect(toIstDateString(new Date(res.body.sale.createdAt))).toBe(YESTERDAY);
    expect(toIstDateString(new Date(res.body.sale.enteredAt))).toBe(istTodayString());
    expect(await stock()).toBe(0);

    expect(await net("pos-receivable")).toBe(250000);
    expect(await net("cash")).toBe(0);
    expect(await net("bank-main")).toBe(0);
    expect(await net("sales-pos")).toBe(-250000);
    expect(await net("cogs")).toBe(155700);
    expect(await trialBalance()).toBe(0);
    for (const kind of ["pos-sale", "pos-cogs"]) expect(toIstDateString((await live(kind))[0].date)).toBe(YESTERDAY);

    const day = (d) => computeRevenue({ since: istDayStart(d), until: istDayEnd(d) });
    expect((await day(YESTERDAY)).posRevenue).toBe(2500);
    expect((await day(istTodayString())).posRevenue).toBe(0);
  });

  it("needs a name and a valid mobile, and leaves stock alone when they are missing", async () => {
    const { sell, stock } = await setup();
    for (const bad of [{ customerName: "  " }, { customerMobile: "" }, { customerMobile: "12345" }]) {
      expect((await sell(bad)).status).toBe(400);
    }
    expect(await stock()).toBe(1);
    expect(await OfflineSale.countDocuments()).toBe(0);
  });

  it("refuses a future, invalid or before-the-books sale date", async () => {
    const { sell, stock } = await setup();
    for (const saleDate of [istDaysAgoString(-1), "2026-02-31", "yesterday", "2020-01-01"]) {
      expect((await sell({ saleDate })).status).toBe(400);
    }
    expect(await stock()).toBe(1);
  });

  it("keeps cash sales as they were: optional customer, today by default, no balance", async () => {
    const { sell } = await setup();
    const res = await sell({ paymentMethod: "Cash", customerName: "", customerMobile: "", saleDate: undefined });

    expect(res.status).toBe(201);
    expect(res.body.sale.outstandingAmount).toBeNull();
    expect(toIstDateString(new Date(res.body.sale.createdAt))).toBe(istTodayString());
    expect(await net("cash")).toBe(250000);
    expect(await net("pos-receivable")).toBe(0);
  });
});

describe("a sale recorded before this feature", () => {
  it("can still be listed and edited, without inventing an entry date", async () => {
    const { auth, sell, edit } = await setup();
    const id = (await sell({ paymentMethod: "Cash" })).body.sale._id;
    await OfflineSale.collection.updateOne(
      { customerName: "Test Customer" },
      { $unset: { payments: "", enteredAt: "", comment: "" } },
    );

    const list = await request(app).get(`${BASE}/sales`).set(auth);
    expect(list.body.summary.outstanding).toBe(0);
    expect((await edit(id, { paymentMethod: "UPI" })).status).toBe(200);
    expect((await OfflineSale.findById(id).lean()).enteredAt).toBeUndefined();
  });
});

describe("payments on a credit sale", () => {
  it("brings the balance down payment by payment and moves it to cash/bank", async () => {
    const { sell, pay } = await setup();
    const id = (await sell()).body.sale._id;

    const first = await pay(id, { amount: 1000, method: "Cash" });
    expect(first.status).toBe(201);
    expect(first.body.sale.outstandingAmount).toBe(1500);

    const second = await pay(id, { amount: 1500, method: "UPI", receivedDate: YESTERDAY });
    expect(second.body.sale.outstandingAmount).toBe(0);

    expect(await net("pos-receivable")).toBe(0);
    expect(await net("cash")).toBe(100000);
    expect(await net("bank-main")).toBe(150000);
    expect(await net("sales-pos")).toBe(-250000);
    expect(await trialBalance()).toBe(0);
    expect(await live("pos-receipt")).toHaveLength(2);

    const again = await reconcileAll();
    expect(again.created + again.updated + again.voided).toBe(0);
  });

  it("never takes more than is owed, even with simultaneous requests", async () => {
    const { sell, pay } = await setup();
    const id = (await sell()).body.sale._id;

    expect((await pay(id, { amount: 2500.01, method: "Cash" })).status).toBe(400);
    const both = await Promise.all([1, 2].map(() => pay(id, { amount: 2000, method: "Cash" })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await OfflineSale.findById(id)).outstandingAmount).toBe(500);
  });

  it("records a repeated request once", async () => {
    const { sell, pay } = await setup();
    const id = (await sell()).body.sale._id;
    const body = { amount: 500, method: "Cash", requestId: "same-form" };

    const both = await Promise.all([pay(id, body), pay(id, body)]);
    expect(both.every((r) => r.body.success)).toBe(true);
    expect((await pay(id, body)).body.sale.outstandingAmount).toBe(2000);
    expect(await net("cash")).toBe(50000);
  });

  it("refuses bad amounts, methods, dates, and sales that are not credit", async () => {
    const { sell, pay } = await setup();
    const id = (await sell()).body.sale._id;
    for (const bad of [
      { amount: 0, method: "Cash" },
      { amount: -5, method: "Cash" },
      { amount: "abc", method: "Cash" },
      { amount: { $gt: 0 }, method: "Cash" },
      { amount: 5, method: "Credit" },
      { amount: 5, method: "Cash", receivedDate: istDaysAgoString(2) },
      { amount: 5, method: "Cash", receivedDate: istDaysAgoString(-1) },
    ]) {
      expect((await pay(id, bad)).status).toBe(400);
    }

    await Product.updateMany({}, { $set: { stock: 1 } });
    const cash = (await sell({ paymentMethod: "Cash" })).body.sale._id;
    expect((await pay(cash, { amount: 5, method: "Cash" })).status).toBe(400);
  });

  it("protects received money from edit, void and delete until the entry is removed", async () => {
    const { auth, sell, edit, pay, stock } = await setup();
    const id = (await sell()).body.sale._id;
    const paid = await pay(id, { amount: 1000, method: "Cash" });
    const paymentId = paid.body.sale.payments[0]._id;

    expect((await edit(id, { paymentMethod: "Cash" })).status).toBe(400);
    expect((await edit(id, { discountAmount: 2000 })).status).toBe(400);
    expect((await request(app).post(`${BASE}/sales/${id}/void`).set(auth).send({})).status).toBe(400);
    expect((await request(app).delete(`${BASE}/sales/${id}`).set(auth)).status).toBe(400);
    expect(await stock()).toBe(0);
    expect((await OfflineSale.findById(id)).voided).toBe(false);

    const ok = await edit(id, { discountAmount: 100 });
    expect(ok.status).toBe(200);
    expect(ok.body.sale.outstandingAmount).toBe(1400);
    expect(await net("pos-receivable")).toBe(140000);

    const removed = await request(app).delete(`${BASE}/sales/${id}/payments/${paymentId}`).set(auth);
    expect(removed.body.sale.outstandingAmount).toBe(2400);
    expect(await net("cash")).toBe(0);
    expect(await live("pos-receipt")).toHaveLength(0);

    expect((await request(app).post(`${BASE}/sales/${id}/void`).set(auth).send({})).status).toBe(200);
    expect(await stock()).toBe(1);
    expect(await net("pos-receivable")).toBe(0);
    expect((await pay(id, { amount: 5, method: "Cash" })).status).toBe(400);
  });

  it("a full reconcile clears a receipt whose payment is gone", async () => {
    const { sell, pay } = await setup();
    const id = (await sell()).body.sale._id;
    await pay(id, { amount: 1000, method: "Cash" });
    await OfflineSale.updateOne({ _id: id }, { $set: { payments: [] } });

    await reconcileAll();
    expect(await live("pos-receipt")).toHaveLength(0);
    expect(await net("pos-receivable")).toBe(250000);
  });
});

describe("GET /sales with credit sales", () => {
  it("reports what is outstanding and filters to unpaid udhaar", async () => {
    const { auth, sell, pay } = await setup();
    const id = (await sell()).body.sale._id;
    await pay(id, { amount: 1000, method: "Cash" });
    await Product.updateMany({}, { $set: { stock: 1 } });
    await sell({ paymentMethod: "Cash" });

    const list = async (qs = "") => (await request(app).get(`${BASE}/sales${qs}`).set(auth)).body;
    const all = await list();
    expect(all.total).toBe(2);
    expect(all.summary.outstanding).toBe(1500);

    const due = await list("?status=due");
    expect(due.sales.map((s) => s._id)).toEqual([id]);
    expect((await list("?paymentMethod=Credit")).total).toBe(1);

    await pay(id, { amount: 1500, method: "UPI" });
    expect((await list("?status=due")).total).toBe(0);
  });

  it("saves, edits, keeps and searches the optional comment", async () => {
    const { auth, sell, edit } = await setup();
    const created = (await sell({ comment: "  Will pay by 10 Jan (cash)  " })).body.sale;
    expect(created.comment).toBe("Will pay by 10 Jan (cash)");

    expect((await edit(created._id)).body.sale.comment).toBe("Will pay by 10 Jan (cash)");
    const found = await request(app).get(`${BASE}/sales?q=${encodeURIComponent("jan (cash)")}`).set(auth);
    expect(found.body.total).toBe(1);
    expect((await edit(created._id, { comment: "" })).body.sale.comment).toBe("");
  });

  it("needs a login", async () => {
    expect((await request(app).post(`${BASE}/sales/${"a".repeat(24)}/payments`).send({})).status).toBe(401);
  });
});

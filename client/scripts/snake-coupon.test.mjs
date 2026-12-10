// Snake coupon + milestone helpers (src/game/snakeCoupon.js): pure functions, nothing hard-coded.
// The offer text is built ONLY from what the existing welcome-coupon API returns (the same source as the
// welcome popup and the top banner); an unusable coupon gives null, which means "show no offer at all".
//   node --test scripts/snake-coupon.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import {
  COUPON_THRESHOLD,
  MILESTONES,
  TERMS_PATH,
  crossedMilestones,
  couponOffer,
  loadCouponState,
  offerDisclaimers,
  shopDestination,
} from "../src/game/snakeCoupon.js";

const COUPON = { code: "WELCOME10", discountType: "percentage", discountValue: 10, maxDiscount: 1000, firstOrderOnly: true, isActive: true };

test("thresholds: the offer is at 150 points, milestones are 50 / 100 / 150", () => {
  assert.equal(COUPON_THRESHOLD, 150);
  assert.deepEqual(MILESTONES, [50, 100, 150]);
});

test("crossedMilestones: each milestone is reported exactly once, on the move that crosses it", () => {
  assert.deepEqual(crossedMilestones(0, 10), []);
  assert.deepEqual(crossedMilestones(40, 50), [50]);
  assert.deepEqual(crossedMilestones(50, 60), []);
  assert.deepEqual(crossedMilestones(90, 100), [100]);
  assert.deepEqual(crossedMilestones(140, 150), [150]);
  assert.deepEqual(crossedMilestones(150, 160), []);
  assert.deepEqual(crossedMilestones(0, 150), [50, 100, 150]); // a jump reports every threshold it passed
  assert.deepEqual(crossedMilestones(50, 50), []);
});

test("crossedMilestones: a new run (score goes back down) is not a crossing, and the same thresholds count again in it", () => {
  assert.deepEqual(crossedMilestones(150, 0), []);
  assert.deepEqual(crossedMilestones(300, 10), []);
  assert.deepEqual(crossedMilestones(140, 150), [150]); // second run reaches 150 -> fires again
});

test("couponOffer: percentage coupon -> English and Hindi lines built from the API fields", () => {
  const en = couponOffer(COUPON, false);
  assert.equal(en.code, "WELCOME10");
  assert.equal(en.headline, "10% OFF on Your First Order — Use code WELCOME10 (up to ₹1000)");
  const hi = couponOffer(COUPON, true);
  assert.equal(hi.code, "WELCOME10");
  assert.equal(hi.headline, "आपके पहले ऑर्डर पर 10% छूट — कोड WELCOME10 इस्तेमाल करें (₹1000 तक)");
});

test("couponOffer: flat coupon, not first-order-only, no max discount", () => {
  const offer = couponOffer({ code: "FLAT100", discountType: "flat", discountValue: 100, firstOrderOnly: false, isActive: true }, false);
  assert.equal(offer.headline, "₹100 OFF on Your Order — Use code FLAT100");
  const hi = couponOffer({ code: "FLAT100", discountType: "flat", discountValue: 100, firstOrderOnly: false, isActive: true }, true);
  assert.equal(hi.headline, "आपके ऑर्डर पर ₹100 की छूट — कोड FLAT100 इस्तेमाल करें");
});

test("couponOffer: the code is never hard-coded (whatever the API says is what is shown)", () => {
  assert.equal(couponOffer({ ...COUPON, code: "DIWALI25" }, false).code, "DIWALI25");
  assert.match(couponOffer({ ...COUPON, code: "DIWALI25" }, false).headline, /DIWALI25/);
  assert.doesNotMatch(couponOffer({ ...COUPON, code: "DIWALI25" }, false).headline, /WELCOME10/);
});

test("couponOffer: anything unusable gives null, so no offer is shown", () => {
  for (const bad of [null, undefined, {}, [], "WELCOME10", 5,
    { ...COUPON, isActive: false },
    { ...COUPON, code: "" },
    { ...COUPON, code: "   " },
    { ...COUPON, code: undefined },
    { ...COUPON, discountValue: 0 },
    { ...COUPON, discountValue: -5 },
    { ...COUPON, discountValue: "ten" },
    { ...COUPON, discountValue: undefined },
  ]) {
    assert.equal(couponOffer(bad, false), null, JSON.stringify(bad));
    assert.equal(couponOffer(bad, true), null, JSON.stringify(bad));
  }
});

test("disclaimers: the existing UP-only delivery sentence and the coupon-terms sentence, in both languages", () => {
  const en = offerDisclaimers(false);
  assert.match(en.delivery, /Uttar Pradesh/);
  assert.match(en.terms, /terms/i);
  assert.match(en.terms, /checkout/i);
  const hi = offerDisclaimers(true);
  assert.match(hi.delivery, /उत्तर प्रदेश/);
  assert.match(hi.terms, /चेकआउट/);
  assert.equal(TERMS_PATH, "/policies/terms-and-conditions");
});

test("shopDestination: bedsheets, with the Hindi route for the Hindi page", () => {
  assert.deepEqual(shopDestination(false), { path: "/category/bedsheets", name: "bedsheets" });
  assert.deepEqual(shopDestination(true), { path: "/hi/category/bedsheets", name: "bedsheets" });
});

test("couponOffer: only the API's own discount types are accepted (a missing or unknown type is never guessed as a percentage)", () => {
  const without = { ...COUPON };
  delete without.discountType;
  for (const bad of [without, { ...COUPON, discountType: "unknown" }, { ...COUPON, discountType: "percent" }, { ...COUPON, discountType: "FLAT" },
    { ...COUPON, discountType: "Percentage" }, { ...COUPON, discountType: 5 }, { ...COUPON, discountType: null }, { ...COUPON, discountType: "" }]) {
    assert.equal(couponOffer(bad, false), null, JSON.stringify(bad));
    assert.equal(couponOffer(bad, true), null, JSON.stringify(bad));
  }
  assert.ok(couponOffer({ ...COUPON, discountType: "percentage" }, false));
  assert.ok(couponOffer({ ...COUPON, discountType: "flat" }, false));
});

test("couponOffer: isActive must really be true (the API only returns active coupons, so anything else is not the contract)", () => {
  const without = { ...COUPON };
  delete without.isActive;
  for (const bad of [without, { ...COUPON, isActive: "true" }, { ...COUPON, isActive: 1 }, { ...COUPON, isActive: null }, { ...COUPON, isActive: false }]) {
    assert.equal(couponOffer(bad, false), null, JSON.stringify(bad));
  }
});

test("couponOffer: discountValue must be a real amount; a percentage cannot be over 100", () => {
  assert.equal(couponOffer({ ...COUPON, discountType: "percentage", discountValue: 101 }, false), null);
  assert.ok(couponOffer({ ...COUPON, discountType: "percentage", discountValue: 100 }, false));
  assert.equal(couponOffer({ ...COUPON, discountValue: NaN }, false), null);
  assert.equal(couponOffer({ ...COUPON, discountValue: Infinity }, false), null);
  assert.ok(couponOffer({ ...COUPON, discountType: "flat", discountValue: 500 }, false)); // a flat amount can be over 100
});

test("couponOffer: maxDiscount is either absent/null/0 (no cap line) or a positive number; anything else is malformed", () => {
  for (const ok of [undefined, null, 0]) {
    const offer = couponOffer({ ...COUPON, maxDiscount: ok }, false);
    assert.ok(offer, String(ok));
    assert.doesNotMatch(offer.headline, /up to/);
  }
  assert.match(couponOffer({ ...COUPON, maxDiscount: 250 }, false).headline, /\(up to ₹250\)$/);
  for (const bad of [-1, "abc", "1000", NaN, Infinity, {}, [], true]) {
    assert.equal(couponOffer({ ...COUPON, maxDiscount: bad }, false), null, String(bad));
  }
});

test("couponOffer: firstOrderOnly is a boolean (or absent = false); anything else, null included, is malformed", () => {
  assert.match(couponOffer({ ...COUPON, firstOrderOnly: false }, false).headline, /on Your Order/);
  const without = { ...COUPON };
  delete without.firstOrderOnly;
  assert.match(couponOffer(without, false).headline, /on Your Order/);
  for (const bad of ["yes", 1, 0, null, {}, []]) assert.equal(couponOffer({ ...COUPON, firstOrderOnly: bad }, false), null, String(bad)); // null is not a boolean either
});

test("loadCouponState: a usable coupon -> ready; no coupon, failure, rejection or a malformed answer -> none (never stuck loading)", async () => {
  assert.deepEqual(await loadCouponState(async () => ({ success: true, coupon: COUPON })), { status: "ready", coupon: COUPON });
  const none = { status: "none", coupon: null };
  assert.deepEqual(await loadCouponState(async () => ({ success: true, coupon: null })), none);
  assert.deepEqual(await loadCouponState(async () => ({ success: false, coupon: null })), none);
  assert.deepEqual(await loadCouponState(async () => ({ success: true, coupon: { ...COUPON, discountType: "unknown" } })), none);
  assert.deepEqual(await loadCouponState(async () => null), none);
  assert.deepEqual(await loadCouponState(async () => "oops"), none);
  assert.deepEqual(await loadCouponState(async () => { throw new Error("network down"); }), none);
  assert.deepEqual(await loadCouponState(() => Promise.reject(new TypeError("Failed to fetch"))), none);
  assert.deepEqual(await loadCouponState(() => { throw new Error("thrown before a promise exists"); }), none);
});

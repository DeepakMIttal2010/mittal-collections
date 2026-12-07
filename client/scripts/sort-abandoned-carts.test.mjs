// Reports > Cart Abandonment > View Details lists every abandoned cart. The
// server sends them oldest first; the owner wants the latest on top and a way
// to sort (owner-approved design 2026-12-07). The order is worked out in the
// browser by src/utils/sortAbandonedCarts.js:
//   latest  (default) abandonedSince, newest first
//   oldest            abandonedSince, oldest first
//   highest           value, biggest first; equal values -> latest first
//   lowest            value, smallest first; equal values -> latest first
// Equal in everything else -> _id, larger first, so the order never jumps.
// A cart with no (or an unreadable) abandonedSince counts as the oldest.
// Unknown mode -> latest. Not an array -> []. The input is never changed.
//   node --test scripts/sort-abandoned-carts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import {
  ABANDONED_SORT_OPTIONS,
  DEFAULT_ABANDONED_SORT,
  sortAbandonedCarts,
} from "../src/utils/sortAbandonedCarts.js";

const cart = (id, value, abandonedSince) => ({ _id: id, name: `Cart ${id}`, value, abandonedSince });

// The server's own order: oldest first.
const FROM_SERVER = [
  cart("a1", 1456, "2026-12-01T16:24:00.000Z"),
  cart("a2", 1184, "2026-12-02T09:53:00.000Z"),
  cart("a3", 1170, "2026-12-05T19:08:00.000Z"),
  cart("a5", 1456, "2026-12-06T10:00:00.000Z"),
  cart("a4", 765, "2026-12-07T04:54:00.000Z"),
];
const ids = (list) => list.map((c) => c._id);

test("the modes offered, and the default, are latest / oldest / highest / lowest", () => {
  assert.equal(DEFAULT_ABANDONED_SORT, "latest");
  assert.deepEqual(
    ABANDONED_SORT_OPTIONS.map((o) => [o.value, o.label]),
    [
      ["latest", "Latest first"],
      ["oldest", "Oldest first"],
      ["highest", "Highest value"],
      ["lowest", "Lowest value"],
    ],
  );
});

test("with no mode given, the latest cart comes first", () => {
  assert.deepEqual(ids(sortAbandonedCarts(FROM_SERVER)), ["a4", "a5", "a3", "a2", "a1"]);
});

test("latest: newest abandonedSince first", () => {
  assert.deepEqual(ids(sortAbandonedCarts(FROM_SERVER, "latest")), ["a4", "a5", "a3", "a2", "a1"]);
});

test("oldest: oldest abandonedSince first", () => {
  assert.deepEqual(ids(sortAbandonedCarts([...FROM_SERVER].reverse(), "oldest")), ["a1", "a2", "a3", "a5", "a4"]);
});

test("highest: biggest value first, equal values latest first", () => {
  assert.deepEqual(ids(sortAbandonedCarts(FROM_SERVER, "highest")), ["a5", "a1", "a2", "a3", "a4"]);
});

test("lowest: smallest value first, equal values latest first", () => {
  assert.deepEqual(ids(sortAbandonedCarts(FROM_SERVER, "lowest")), ["a4", "a3", "a2", "a5", "a1"]);
});

test("highest / lowest: equal values go latest first even when the OLDER cart has the larger _id", () => {
  // z9 is older but has the larger _id; z1 is newer. Date first, _id only as the last tie-break.
  const older = cart("z9", 800, "2026-12-01T10:00:00.000Z");
  const newer = cart("z1", 800, "2026-12-06T10:00:00.000Z");
  const other = cart("m5", 500, "2026-12-03T10:00:00.000Z");
  for (const list of [[older, newer, other], [newer, other, older], [other, older, newer]]) {
    assert.deepEqual(ids(sortAbandonedCarts(list, "highest")), ["z1", "z9", "m5"]);
    assert.deepEqual(ids(sortAbandonedCarts(list, "lowest")), ["m5", "z1", "z9"]);
  }
});

test("equal in everything: the larger _id first, whatever order they came in", () => {
  const same = "2026-12-03T10:00:00.000Z";
  const list = [cart("b1", 500, same), cart("b3", 500, same), cart("b2", 500, same)];
  for (const mode of ["latest", "oldest", "highest", "lowest"]) {
    assert.deepEqual(ids(sortAbandonedCarts(list, mode)), ["b3", "b2", "b1"], mode);
    assert.deepEqual(ids(sortAbandonedCarts([...list].reverse(), mode)), ["b3", "b2", "b1"], `${mode} reversed`);
  }
});

test("a cart with no or an unreadable date counts as the oldest", () => {
  const list = [
    cart("c1", 100, "2026-12-03T10:00:00.000Z"),
    cart("c2", 100, null),
    cart("c3", 100, undefined),
    cart("c4", 100, "not a date"),
    cart("c5", 100, "2026-12-04T10:00:00.000Z"),
  ];
  assert.deepEqual(ids(sortAbandonedCarts(list, "latest")).slice(0, 2), ["c5", "c1"]);
  assert.deepEqual(ids(sortAbandonedCarts(list, "oldest")).slice(-2), ["c1", "c5"]);
  assert.deepEqual(new Set(ids(sortAbandonedCarts(list, "latest")).slice(2)), new Set(["c2", "c3", "c4"]));
});

test("the list it was given is not changed, and a new array comes back", () => {
  const input = [...FROM_SERVER];
  const before = JSON.stringify(input);
  const out = sortAbandonedCarts(input, "latest");
  assert.equal(JSON.stringify(input), before);
  assert.notEqual(out, input);
  assert.equal(out.length, input.length);
});

test("an unknown mode falls back to latest", () => {
  assert.deepEqual(ids(sortAbandonedCarts(FROM_SERVER, "nonsense")), ["a4", "a5", "a3", "a2", "a1"]);
  assert.deepEqual(ids(sortAbandonedCarts(FROM_SERVER, "")), ["a4", "a5", "a3", "a2", "a1"]);
});

test("not a list gives an empty list", () => {
  for (const bad of [undefined, null, "carts", 5, { length: 2 }]) {
    assert.deepEqual(sortAbandonedCarts(bad, "latest"), [], String(bad));
  }
});

test("values are compared as numbers (1000 is more than 999)", () => {
  const list = [cart("d1", 999, "2026-12-01T00:00:00.000Z"), cart("d2", 1000, "2026-12-01T00:00:00.000Z")];
  assert.deepEqual(ids(sortAbandonedCarts(list, "highest")), ["d2", "d1"]);
  assert.deepEqual(ids(sortAbandonedCarts(list, "lowest")), ["d1", "d2"]);
});

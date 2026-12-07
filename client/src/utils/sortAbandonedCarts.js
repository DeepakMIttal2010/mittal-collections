// Reports > Cart Abandonment > View Details (owner-approved 2026-12-07): the
// server sends the abandoned carts oldest first; the page shows the latest on
// top and lets the admin sort. The order is worked out here, in the browser.
//   latest  (default)  abandonedSince, newest first
//   oldest             abandonedSince, oldest first
//   highest            value, biggest first; equal values -> latest first
//   lowest             value, smallest first; equal values -> latest first
// Equal in everything else -> _id, larger first, so the order never jumps.
// A cart with no (or an unreadable) abandonedSince counts as the oldest.
// An unknown mode behaves as "latest"; something that is not a list gives [];
// the list it was given is never changed.

export const ABANDONED_SORT_OPTIONS = [
  { value: "latest", label: "Latest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "highest", label: "Highest value" },
  { value: "lowest", label: "Lowest value" },
];

export const DEFAULT_ABANDONED_SORT = "latest";

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const timeOf = (cart) => {
  const time = Date.parse(cart?.abandonedSince);
  return Number.isNaN(time) ? -Infinity : time;
};
const valueOf = (cart) => Number(cart?.value) || 0;
const idOf = (cart) => String(cart?._id ?? "");

const newestFirst = (a, b) => compare(timeOf(b), timeOf(a));
const largerIdFirst = (a, b) => compare(idOf(b), idOf(a));

const COMPARATORS = {
  latest: [newestFirst],
  oldest: [(a, b) => compare(timeOf(a), timeOf(b))],
  highest: [(a, b) => compare(valueOf(b), valueOf(a)), newestFirst],
  lowest: [(a, b) => compare(valueOf(a), valueOf(b)), newestFirst],
};

export const sortAbandonedCarts = (carts, mode = DEFAULT_ABANDONED_SORT) => {
  if (!Array.isArray(carts)) return [];
  const steps = [...(COMPARATORS[mode] || COMPARATORS[DEFAULT_ABANDONED_SORT]), largerIdFirst];
  return [...carts].sort((a, b) => {
    for (const step of steps) {
      const result = step(a, b);
      if (result !== 0) return result;
    }
    return 0;
  });
};

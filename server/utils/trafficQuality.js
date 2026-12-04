// "Likely automated" visits (owner decision 2026-12-03). The ONE definition,
// used by the Reports numbers and by every list behind them, so a number
// and its list can never disagree.
//
// A visit is likely automated when its country was recorded, is not India,
// it came from a Desktop browser and no city was recorded. Evidence: those
// visits (Japan, Singapore, China...) each open one different page with a
// fresh visitor ID every few minutes, and GA4 sees none of them. Indian
// Desktop visits without a city are deliberately NOT matched, so a real
// Indian customer is never hidden.
//
// Nothing is deleted or marked in the database: visits are classified when
// a report is built. This is a label for suspected traffic, not proof.

const EMPTY = ["", null];

// MongoDB match for a likely-automated visit. A missing field counts as null.
export const LIKELY_AUTOMATED_MATCH = {
  country: { $nin: [...EMPTY, "IN"] },
  device: "Desktop",
  city: { $in: EMPTY },
};

// The same rule for a visit object already loaded.
export const isLikelyAutomated = (visit = {}) => {
  const country = visit.country ?? null;
  const city = visit.city ?? null;
  return !EMPTY.includes(country) && country !== "IN" && visit.device === "Desktop" && EMPTY.includes(city);
};

// The same rule as an aggregation expression over a visit's own fields
// (for counting inside $group). $ifNull turns a missing field into null.
export const LIKELY_AUTOMATED_EXPR = {
  $and: [
    { $not: [{ $in: [{ $ifNull: ["$country", null] }, [...EMPTY, "IN"]] }] },
    { $eq: ["$device", "Desktop"] },
    { $in: [{ $ifNull: ["$city", null] }, EMPTY] },
  ],
};

// Extra match that leaves likely-automated visits out.
export const HUMAN_MATCH = { $nor: [LIKELY_AUTOMATED_MATCH] };

export const TRAFFIC_MODES = ["all", "human"];

// "all" when absent; null when the value is not one we know (-> 400).
export const parseTrafficMode = (value) => {
  if (value === undefined || value === "") return "all";
  const mode = String(value);
  return TRAFFIC_MODES.includes(mode) ? mode : null;
};

// What to add to a visit match for the chosen mode.
export const trafficMatch = (mode) => (mode === "human" ? HUMAN_MATCH : {});

import PageVisit from "../models/PageVisit.js";
import SearchLog from "../models/SearchLog.js";
import { istDayStart, istDayEnd, istDaysAgoString, istTodayString } from "../utils/istDate.js";
import { funnelStepMatch, isFunnelStep } from "../utils/funnelSteps.js";
import { parseTrafficMode, trafficMatch } from "../utils/trafficQuality.js";

// SC-3b: the records behind the Reports page's traffic sections.
// GET /api/admin/reports/traffic-details
//   metric=visits   with ONE of: path=... | device=... |
//                   country=&region=&city= | step=visitors|product|cart|checkout
//   metric=searches query=... [&zero=1]
// Filters match the sections' own grouping exactly, so each list totals its
// row; the funnel steps come from utils/funnelSteps.js (shared with the
// report). "(none)" stands for a value that was never recorded (null).
//
// Privacy (owner decision B, 2026-12-02): a visit row is ONLY time, page,
// device and location -- no visitor ID, user, name, email or phone, on
// screen or in the export. Visitor counts are computed here. A search row is
// only query, time and result count.

const PAGE_SIZES = new Set([25, 50, 100]);
const EXPORT_CAP = 5000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NONE = "(none)";
const MAX_VALUE = 300;

const parseRange = (query) => {
  if (query.startDate || query.endDate) {
    if (!DATE_RE.test(String(query.startDate || "")) || !DATE_RE.test(String(query.endDate || ""))) return null;
    return { $gte: istDayStart(query.startDate), $lte: istDayEnd(query.endDate) };
  }
  const days = Math.min(Math.max(parseInt(query.days, 10) || 30, 1), 366);
  return { $gte: istDayStart(istDaysAgoString(days - 1)), $lte: istDayEnd(istTodayString()) };
};

const keyValue = (raw) => {
  const value = String(raw).slice(0, MAX_VALUE);
  return value === NONE ? null : value;
};

// The visits filter for one section row; null when the request names none.
const visitsFilter = (query) => {
  if (query.step !== undefined) return isFunnelStep(String(query.step)) ? funnelStepMatch(String(query.step)) : "bad-step";
  if (query.path !== undefined) return { path: keyValue(query.path) };
  if (query.device !== undefined) return { device: keyValue(query.device) };
  if (query.country !== undefined || query.region !== undefined || query.city !== undefined) {
    return {
      country: keyValue(query.country ?? NONE),
      region: keyValue(query.region ?? NONE),
      city: keyValue(query.city ?? NONE),
    };
  }
  return null;
};

export const getTrafficDetails = async (req, res) => {
  try {
    const metric = String(req.query.metric || "");
    if (metric !== "visits" && metric !== "searches") {
      return res.status(400).json({ success: false, message: "Unknown metric" });
    }
    const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
    if (!PAGE_SIZES.has(limit)) {
      return res.status(400).json({ success: false, message: "Rows per page must be 25, 50 or 100" });
    }
    // Reports traffic switch (utils/trafficQuality.js); visits only.
    const trafficMode = parseTrafficMode(req.query.traffic);
    if (!trafficMode) return res.status(400).json({ success: false, message: "traffic must be all or human" });
    const range = parseRange(req.query);
    if (!range) return res.status(400).json({ success: false, message: "Dates must be YYYY-MM-DD" });

    const exporting = req.query.export === "1" || req.query.export === "true";
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const skip = exporting ? 0 : (page - 1) * limit;
    const take = exporting ? EXPORT_CAP : limit;
    const direction = req.query.order === "asc" ? 1 : -1;
    const sort = { createdAt: direction, _id: direction };

    let rows;
    let total;
    let totals;

    if (metric === "visits") {
      const filter = visitsFilter(req.query);
      if (filter === "bad-step") return res.status(400).json({ success: false, message: "Unknown funnel step" });
      if (!filter) return res.status(400).json({ success: false, message: "Choose a page, device, location or funnel step" });
      const match = { createdAt: range, ...filter, ...trafficMatch(trafficMode) };
      const [docs, count, visitorsAgg] = await Promise.all([
        PageVisit.find(match).sort(sort).skip(skip).limit(take).select("createdAt path device country region city").lean(),
        PageVisit.countDocuments(match),
        PageVisit.aggregate([{ $match: match }, { $group: { _id: "$visitorId" } }, { $count: "count" }]),
      ]);
      total = count;
      totals = { visits: count, visitors: visitorsAgg[0]?.count || 0 };
      rows = docs.map((v) => ({
        id: String(v._id),
        date: v.createdAt,
        path: v.path || "",
        device: v.device ?? null,
        country: v.country ?? null,
        region: v.region ?? null,
        city: v.city ?? null,
      }));
    } else {
      if (req.query.query === undefined) {
        return res.status(400).json({ success: false, message: "Choose a search query" });
      }
      const match = { createdAt: range, query: String(req.query.query).slice(0, MAX_VALUE) };
      if (req.query.zero === "1" || req.query.zero === "true") match.resultCount = 0;
      const [docs, count] = await Promise.all([
        SearchLog.find(match).sort(sort).skip(skip).limit(take).select("createdAt query resultCount").lean(),
        SearchLog.countDocuments(match),
      ]);
      total = count;
      totals = { searches: count };
      rows = docs.map((s) => ({ id: String(s._id), date: s.createdAt, query: s.query, resultCount: s.resultCount ?? 0 }));
    }

    res.status(200).json({
      success: true,
      metric,
      rows,
      total,
      totals,
      page: exporting ? 1 : page,
      limit: exporting ? rows.length : limit,
      totalPages: exporting ? 1 : Math.max(1, Math.ceil(total / limit)),
      truncated: exporting && total > EXPORT_CAP,
    });
  } catch (error) {
    console.error("Traffic details error:", error?.name || "Error");
    res.status(500).json({ success: false, message: "Unable to load traffic details" });
  }
};

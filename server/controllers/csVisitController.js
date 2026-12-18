import crypto from "crypto";

import CsVisit from "../models/CsVisit.js";
import { isDatacenterIp } from "../utils/isDatacenterIp.js";
import {
  getClientIpForGeo,
  getDeviceType,
  getLocation,
  isBotUserAgent,
} from "./analyticsController.js";

// Visit log for the CS Geetika Mittal profile site. Separate from the shop's
// PageVisit on purpose (see models/CsVisit.js). Same bot / datacenter filters
// as the shop's recordVisit, no IP/city stored.

// One optional path segment of lowercase letters/digits/hyphens, no query
// string, no dots: the only shapes the profile site can produce.
const CS_PATH_RE = /^\/cs-geetika-mittal(?:\/[a-z0-9-]{1,40})?\/?$/;
const VISITOR_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const SHOP_HOST_RE = /(^|\.)mittalcollections\.com$/i;

const normalisePath = (path) => {
  if (typeof path !== "string" || path.length > 120 || !CS_PATH_RE.test(path)) return null;
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
};

// Referring host only. The site's own host, non-http(s) schemes and anything
// unparseable become "" (direct).
const referrerHost = (value) => {
  if (typeof value !== "string" || !value || value.length > 300) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    const host = url.hostname.toLowerCase();
    if (!host || host.length > 100 || SHOP_HOST_RE.test(host)) return "";
    return host;
  } catch {
    return "";
  }
};

export const recordCsVisit = async (req, res) => {
  try {
    const { path, visitorId, referrer, entry } = req.body || {};

    const cleanPath = normalisePath(path);
    if (!cleanPath) {
      return res.status(400).json({ success: false, message: "Invalid path" });
    }
    if (typeof visitorId !== "string" || !VISITOR_ID_RE.test(visitorId)) {
      return res.status(400).json({ success: false, message: "Invalid visitorId" });
    }

    // Accept-and-drop, like the shop's recordVisit: a bot doesn't care and
    // there's no reason to spend a write on traffic the report excludes.
    if (isBotUserAgent(req.headers["user-agent"])) {
      return res.status(201).json({ success: true });
    }
    const clientIp = getClientIpForGeo(req);
    if (await isDatacenterIp(clientIp)) {
      return res.status(201).json({ success: true });
    }

    await CsVisit.create({
      path: cleanPath,
      visitorId,
      device: getDeviceType(req.headers["user-agent"]),
      country: getLocation(clientIp).country,
      referrer: referrerHost(referrer),
      entry: entry === true,
    });

    res.status(201).json({ success: true });
  } catch (error) {
    console.error("Record CS Visit Error:", error);
    res.status(500).json({ success: false, message: "Unable to record visit" });
  }
};

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

const parseDate = (value) => {
  if (typeof value !== "string" || value.length > 40) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const visitorTag = (visitorId) =>
  crypto.createHash("sha256").update(visitorId).digest("hex").slice(0, 6);

// Full Admin only (see routes). Read-only report: totals, pages, days,
// devices, countries, referrers (session entries only) and the latest visits.
export const getCsVisitReport = async (req, res) => {
  try {
    const to = req.query.to === undefined ? new Date() : parseDate(req.query.to);
    const from = req.query.from === undefined ? (to ? new Date(to.getTime() - 30 * DAY_MS) : null) : parseDate(req.query.from);

    if (!to || !from || from > to || to - from > MAX_RANGE_DAYS * DAY_MS) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }

    const match = { createdAt: { $gte: from, $lte: to } };
    const visitorsBy = (field, labelFn = "$_id") => [
      { $match: match },
      { $group: { _id: field, v: { $addToSet: "$visitorId" } } },
      { $project: { _id: 0, key: labelFn, visitors: { $size: "$v" } } },
      { $sort: { visitors: -1, key: 1 } },
    ];

    const [totalsRows, byPage, byDay, byDevice, byCountry, byReferrer, recent] = await Promise.all([
      CsVisit.aggregate([
        { $match: match },
        { $group: { _id: null, pageViews: { $sum: 1 }, visits: { $sum: { $cond: ["$entry", 1, 0] } }, v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, pageViews: 1, visits: 1, uniqueVisitors: { $size: "$v" } } },
      ]),
      CsVisit.aggregate([
        { $match: match },
        { $group: { _id: "$path", views: { $sum: 1 }, v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, path: "$_id", views: 1, visitors: { $size: "$v" } } },
        { $sort: { views: -1, path: 1 } },
      ]),
      CsVisit.aggregate([
        { $match: match },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } }, pageViews: { $sum: 1 }, v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, date: "$_id", pageViews: 1, visitors: { $size: "$v" } } },
        { $sort: { date: 1 } },
      ]),
      CsVisit.aggregate(visitorsBy("$device")),
      CsVisit.aggregate(visitorsBy("$country")),
      CsVisit.aggregate([
        { $match: { ...match, entry: true } },
        { $group: { _id: "$referrer", v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, key: "$_id", visitors: { $size: "$v" } } },
        { $sort: { visitors: -1, key: 1 } },
      ]),
      CsVisit.find(match).sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    res.json({
      success: true,
      range: { from, to },
      totals: totalsRows[0] || { pageViews: 0, visits: 0, uniqueVisitors: 0 },
      byPage,
      byDay,
      byDevice: byDevice.map((r) => ({ device: r.key, visitors: r.visitors })),
      byCountry: byCountry.map((r) => ({ country: r.key || "Unknown", visitors: r.visitors })),
      byReferrer: byReferrer.map((r) => ({ referrer: r.key || "(direct)", visitors: r.visitors })),
      // Only a short one-way tag of the visitor id, never the id itself.
      recent: recent.map((r) => ({
        at: r.createdAt,
        path: r.path,
        device: r.device,
        country: r.country || "Unknown",
        referrer: r.entry ? r.referrer || "(direct)" : "",
        entry: !!r.entry,
        visitor: visitorTag(r.visitorId),
      })),
    });
  } catch (error) {
    console.error("CS Visit Report Error:", error);
    res.status(500).json({ success: false, message: "Unable to load the report" });
  }
};

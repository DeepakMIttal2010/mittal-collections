import crypto from "crypto";

import AcVisit from "../models/AcVisit.js";
import { isDatacenterIp } from "../utils/isDatacenterIp.js";
import {
  getClientIpForGeo,
  getDeviceType,
  getLocation,
  isBotUserAgent,
} from "./analyticsController.js";

// Visit log for the Accounting Services pages. Separate from the shop's PageVisit and
// from the CS log on purpose (see models/AcVisit.js). Same bot / datacenter
// filters as the shop's recordVisit; no IP/city stored.

// Only the two pages that exist (English / Hindi), optional trailing slash, no
// query string and no dots.
const AC_PATH_RE = /^\/(?:hi\/)?accounting-services\/?$/;
const VISITOR_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const SHOP_HOST_RE = /(^|\.)mittalcollections\.com$/i;
// Campaign tags (utm_source / utm_medium / utm_campaign): lowercase letters,
// digits, hyphen, underscore, 1-40 chars. Anything else is dropped to "".
const UTM_RE = /^[a-z0-9_-]{1,40}$/;

const normalisePath = (path) => {
  if (typeof path !== "string" || path.length > 120 || !AC_PATH_RE.test(path)) return null;
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
};

const cleanUtm = (value) => {
  if (typeof value !== "string" || value.length > 80) return "";
  const lower = value.trim().toLowerCase();
  return UTM_RE.test(lower) ? lower : "";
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

export const recordAcVisit = async (req, res) => {
  try {
    const { path, visitorId, referrer, entry, utmSource, utmMedium, utmCampaign } = req.body || {};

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

    const isEntry = entry === true;
    await AcVisit.create({
      path: cleanPath,
      visitorId,
      device: getDeviceType(req.headers["user-agent"]),
      country: getLocation(clientIp).country,
      referrer: referrerHost(referrer),
      entry: isEntry,
      // campaign tags only mean something on the session's first page view
      utmSource: isEntry ? cleanUtm(utmSource) : "",
      utmMedium: isEntry ? cleanUtm(utmMedium) : "",
      utmCampaign: isEntry ? cleanUtm(utmCampaign) : "",
    });

    res.status(201).json({ success: true });
  } catch (error) {
    console.error("Record Accounting Visit Error:", error);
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
// devices, countries, referrers and campaigns (session entries only) and the
// latest visits.
export const getAcVisitReport = async (req, res) => {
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

    const [totalsRows, byPage, byDay, byDevice, byCountry, byReferrer, byCampaign, recent] = await Promise.all([
      AcVisit.aggregate([
        { $match: match },
        { $group: { _id: null, pageViews: { $sum: 1 }, visits: { $sum: { $cond: ["$entry", 1, 0] } }, v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, pageViews: 1, visits: 1, uniqueVisitors: { $size: "$v" } } },
      ]),
      AcVisit.aggregate([
        { $match: match },
        { $group: { _id: "$path", views: { $sum: 1 }, v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, path: "$_id", views: 1, visitors: { $size: "$v" } } },
        { $sort: { views: -1, path: 1 } },
      ]),
      AcVisit.aggregate([
        { $match: match },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } }, pageViews: { $sum: 1 }, v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, date: "$_id", pageViews: 1, visitors: { $size: "$v" } } },
        { $sort: { date: 1 } },
      ]),
      AcVisit.aggregate(visitorsBy("$device")),
      AcVisit.aggregate(visitorsBy("$country")),
      AcVisit.aggregate([
        { $match: { ...match, entry: true } },
        { $group: { _id: "$referrer", v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, key: "$_id", visitors: { $size: "$v" } } },
        { $sort: { visitors: -1, key: 1 } },
      ]),
      // Visits (session entries) grouped by the campaign tags of the link used.
      AcVisit.aggregate([
        { $match: { ...match, entry: true } },
        { $group: { _id: { source: "$utmSource", medium: "$utmMedium", campaign: "$utmCampaign" }, visits: { $sum: 1 }, v: { $addToSet: "$visitorId" } } },
        { $project: { _id: 0, source: "$_id.source", medium: "$_id.medium", campaign: "$_id.campaign", visits: 1, visitors: { $size: "$v" } } },
        { $sort: { visits: -1, campaign: 1, source: 1, medium: 1 } },
      ]),
      AcVisit.find(match).sort({ createdAt: -1 }).limit(50).lean(),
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
      byCampaign: byCampaign.map((r) => ({
        source: r.source || "(none)",
        medium: r.medium || "(none)",
        campaign: r.campaign || "(none)",
        visits: r.visits,
        visitors: r.visitors,
      })),
      // Only a short one-way tag of the visitor id, never the id itself.
      recent: recent.map((r) => ({
        at: r.createdAt,
        path: r.path,
        device: r.device,
        country: r.country || "Unknown",
        referrer: r.entry ? r.referrer || "(direct)" : "",
        campaign: r.entry ? r.utmCampaign || "" : "",
        entry: !!r.entry,
        visitor: visitorTag(r.visitorId),
      })),
    });
  } catch (error) {
    console.error("Accounting Visit Report Error:", error);
    res.status(500).json({ success: false, message: "Unable to load the report" });
  }
};

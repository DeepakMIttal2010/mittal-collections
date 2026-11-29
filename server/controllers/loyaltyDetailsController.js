import mongoose from "mongoose";

import LoyaltyTransaction from "../models/LoyaltyTransaction.js";
import Order from "../models/Order.js";
import User from "../models/User.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { istDayStart, istDayEnd, istDaysAgoString, istTodayString } from "../utils/istDate.js";

// SC-1: the rows behind each Loyalty & Referral tile on the Reports page.
// GET /api/admin/reports/loyalty-details?metric=...
//
// Every metric uses exactly the same filter as the tile in
// adminController.getReportsData, so the rows always add up to the
// number on the tile (totalPoints / total). Range metrics use the same
// IST calendar-day range (startDate/endDate, or the days preset);
// "now" metrics (pendingNow, owedNow) are snapshots and ignore it.
//
// Owner decisions (2026-11-28): page size 25/50/100, newest first (D5);
// export=1 returns every filtered row up to 5,000, flagged when capped
// (D2); customer email/mobile only for the Full Admin or staff with the
// "customers" permission -- decided here on the server, for the screen
// and the export alike (D3).

const PAGE_SIZES = new Set([25, 50, 100]);
const EXPORT_CAP = 5000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const LEGACY_REVIEW_BONUS = "Bonus for an approved product review";

// Transaction-based metrics: the filter, and how the tile shows the sum.
const TX_METRICS = {
  earned: { match: { type: { $in: ["earned", "referral_bonus", "clawback", "debt_recovered"] } }, abs: false },
  redeemed: { match: { type: "redeemed" }, abs: true },
  expired: { match: { type: "expired" }, abs: true },
  referralBonus: { match: { type: "referral_bonus" }, abs: false },
  referralConversions: { match: { type: "referral_bonus", description: "Referral signup bonus" }, abs: false },
  reviewBonus: {
    match: { type: "earned", $or: [{ source: "review" }, { description: LEGACY_REVIEW_BONUS }] },
    abs: false,
  },
  refunded: { match: { type: "refunded" }, abs: false },
  clawedBack: { match: { type: { $in: ["clawback", "debt_recovered"] } }, abs: true },
};
const METRICS = new Set([...Object.keys(TX_METRICS), "referralSignups", "pendingNow", "owedNow"]);
const SNAPSHOTS = new Set(["pendingNow", "owedNow"]);

const canSeeContactDetails = (user) => !user.adminRole || (user.adminRole.permissions || []).includes("customers");

const customerOf = (user, piiAllowed) => {
  if (!user) return null;
  const base = { id: String(user._id), name: user.name || "" };
  return piiAllowed ? { ...base, email: user.email || "", mobile: user.mobile || "" } : base;
};

const parseRange = (query) => {
  if (query.startDate || query.endDate) {
    if (!DATE_RE.test(String(query.startDate || "")) || !DATE_RE.test(String(query.endDate || ""))) return null;
    return { $gte: istDayStart(query.startDate), $lte: istDayEnd(query.endDate) };
  }
  const days = Math.min(Math.max(parseInt(query.days, 10) || 30, 1), 366);
  return { $gte: istDayStart(istDaysAgoString(days - 1)), $lte: istDayEnd(istTodayString()) };
};

// Users whose name (and, only when allowed, email/mobile) matches.
const matchingUserIds = async (search, piiAllowed) => {
  const pattern = new RegExp(escapeRegex(search), "i");
  const or = [{ name: pattern }];
  if (piiAllowed) or.push({ email: pattern }, { mobile: pattern });
  const users = await User.find({ $or: or }).select("_id").limit(2000).lean();
  return users.map((u) => u._id);
};

const sumPoints = async (Model, match, field = "$points") => {
  const [row] = await Model.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: field } } }]);
  return row?.total || 0;
};

export const getLoyaltyDetails = async (req, res) => {
  try {
    const metric = String(req.query.metric || "");
    if (!METRICS.has(metric)) {
      return res.status(400).json({ success: false, message: "Unknown metric" });
    }

    const exporting = req.query.export === "1" || req.query.export === "true";
    const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
    if (!PAGE_SIZES.has(limit)) {
      return res.status(400).json({ success: false, message: "Rows per page must be 25, 50 or 100" });
    }
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const direction = req.query.order === "asc" ? 1 : -1;
    const byPoints = req.query.sort === "points";
    const search = String(req.query.search || "").trim().slice(0, 100);

    const snapshot = SNAPSHOTS.has(metric);
    const range = snapshot ? null : parseRange(req.query);
    if (!snapshot && !range) {
      return res.status(400).json({ success: false, message: "Dates must be YYYY-MM-DD" });
    }

    const piiAllowed = canSeeContactDetails(req.user);
    const skip = exporting ? 0 : (page - 1) * limit;
    const take = exporting ? EXPORT_CAP : limit;
    const searchIsId = OBJECT_ID_RE.test(search);
    const searchUsers = search && !searchIsId ? await matchingUserIds(search, piiAllowed) : null;

    let rows;
    let total;
    let totalPoints = null;

    if (TX_METRICS[metric]) {
      const { match: base, abs } = TX_METRICS[metric];
      const match = { ...base, createdAt: range };
      if (searchIsId) {
        const id = new mongoose.Types.ObjectId(search);
        match.$and = [{ $or: [{ order: id }, { user: id }, { _id: id }] }];
      } else if (searchUsers) {
        match.user = { $in: searchUsers };
      }
      const sort = byPoints ? { points: direction, _id: direction } : { createdAt: direction, _id: direction };
      const [docs, count, sum] = await Promise.all([
        LoyaltyTransaction.find(match).sort(sort).skip(skip).limit(take).populate("user", "name email mobile").lean(),
        LoyaltyTransaction.countDocuments(match),
        sumPoints(LoyaltyTransaction, match),
      ]);
      total = count;
      totalPoints = abs ? Math.abs(sum) : sum;
      rows = docs.map((tx) => ({
        id: String(tx._id),
        date: tx.createdAt,
        customer: customerOf(tx.user, piiAllowed),
        order: tx.order ? { id: String(tx.order) } : null,
        points: tx.points,
        type: tx.type,
        source: tx.source || null,
        description: tx.description || "",
      }));
    } else if (metric === "referralSignups") {
      const match = { referredBy: { $ne: null }, createdAt: range };
      if (searchIsId) match._id = new mongoose.Types.ObjectId(search);
      else if (searchUsers) match._id = { $in: searchUsers };
      const [docs, count] = await Promise.all([
        User.find(match)
          .sort({ createdAt: direction, _id: direction })
          .skip(skip)
          .limit(take)
          .select("name email mobile createdAt referredBy")
          .populate("referredBy", "name")
          .lean(),
        User.countDocuments(match),
      ]);
      total = count;
      rows = docs.map((user) => ({
        id: String(user._id),
        date: user.createdAt,
        customer: customerOf(user, piiAllowed),
        referrer: user.referredBy ? { id: String(user.referredBy._id), name: user.referredBy.name || "" } : null,
        order: null,
        points: null,
        type: "referral_signup",
        source: "referral",
        description: "Joined through a referral",
      }));
    } else if (metric === "pendingNow") {
      const match = { orderStatus: "Delivered", pointsCredited: { $ne: true }, pointsAvailableAt: { $exists: true } };
      if (searchIsId) {
        const id = new mongoose.Types.ObjectId(search);
        match.$or = [{ _id: id }, { user: id }];
      } else if (searchUsers) {
        match.user = { $in: searchUsers };
      }
      const pointsExpr = { $subtract: ["$pointsEarned", { $ifNull: ["$pointsClawedBack", 0] }] };
      const sort = byPoints ? { points: direction, _id: direction } : { pointsAvailableAt: direction, _id: direction };
      const [docs, count, sum] = await Promise.all([
        Order.aggregate([
          { $match: match },
          { $addFields: { points: pointsExpr } },
          { $sort: sort },
          { $skip: skip },
          { $limit: take },
          { $project: { user: 1, points: 1, pointsAvailableAt: 1 } },
        ]),
        Order.countDocuments(match),
        sumPoints(Order, match, pointsExpr),
      ]);
      const users = await User.find({ _id: { $in: docs.map((d) => d.user).filter(Boolean) } })
        .select("name email mobile")
        .lean();
      const byId = new Map(users.map((u) => [String(u._id), u]));
      total = count;
      totalPoints = sum;
      rows = docs.map((order) => ({
        id: String(order._id),
        date: order.pointsAvailableAt,
        customer: customerOf(byId.get(String(order.user)), piiAllowed),
        order: { id: String(order._id) },
        points: order.points,
        type: "pending",
        source: "order",
        description: "Points released when the return window closes",
      }));
    } else {
      // owedNow
      const match = { loyaltyPointsOwed: { $gt: 0 } };
      if (searchIsId) match._id = new mongoose.Types.ObjectId(search);
      else if (searchUsers) match._id = { $in: searchUsers };
      // A snapshot with no meaningful date: always ordered by points owed.
      const sort = { loyaltyPointsOwed: direction, _id: direction };
      const [docs, count, sum] = await Promise.all([
        User.find(match).sort(sort).skip(skip).limit(take).select("name email mobile loyaltyPointsOwed updatedAt").lean(),
        User.countDocuments(match),
        sumPoints(User, match, "$loyaltyPointsOwed"),
      ]);
      total = count;
      totalPoints = sum;
      rows = docs.map((user) => ({
        id: String(user._id),
        date: null,
        customer: customerOf(user, piiAllowed),
        order: null,
        points: user.loyaltyPointsOwed,
        type: "owed",
        source: null,
        description: "Points owed after a clawback found them already spent",
      }));
    }

    res.status(200).json({
      success: true,
      metric,
      snapshot,
      piiAllowed,
      rows,
      total,
      totalPoints,
      page: exporting ? 1 : page,
      limit: exporting ? rows.length : limit,
      totalPages: exporting ? 1 : Math.max(1, Math.ceil(total / limit)),
      truncated: exporting && total > EXPORT_CAP,
    });
  } catch (error) {
    console.error("Loyalty details error:", error?.name || "Error");
    res.status(500).json({ success: false, message: "Unable to load loyalty details" });
  }
};

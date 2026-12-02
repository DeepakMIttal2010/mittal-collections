import Order from "../models/Order.js";
import User from "../models/User.js";
import { computeRevenue } from "../utils/revenue.js";
import { computeSoldItems, soldItemLinesFor } from "../utils/soldItems.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { istDayStart, istDayEnd, istDaysAgoString, istTodayString } from "../utils/istDate.js";

// SC-2: the records behind the Revenue, Orders and Avg. Order Value tiles
// on the Reports page. GET /api/admin/reports/sales-details?metric=...
//
//   metric=revenue  one line per online sale (its ship date), POS sale (sale
//                   date) and refund (refund date, negative). The lines come
//                   from computeRevenue({ includeLines }) -- the very code
//                   that makes the tile -- so their net adds up to it to the
//                   paisa. totals.aov = net / (online + POS lines); refunds
//                   aren't sales (D4).
//   metric=orders   orders PLACED in the range (createdAt), every status and
//                   soft-deleted ones too, exactly like the tile (D3).
//
// Owner decisions (2026-11-29): type filter online|pos|refund (D2), status
// filter (D3), 25/50/100 rows, export every filtered row up to 5,000,
// search by full/partial order ID or customer name (D8), email/mobile only
// for the Full Admin or staff with the Customers permission, and order
// links only for viewers with the Orders permission (D7) -- both decided
// here, for the screen and the export alike.

const PAGE_SIZES = new Set([25, 50, 100]);
const EXPORT_CAP = 5000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TYPES = new Set(["online", "pos", "refund"]);
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const STATUSES = new Set(Order.schema.path("orderStatus").enumValues);

const hasPermission = (user, key) => !user.adminRole || (user.adminRole.permissions || []).includes(key);

const parseRange = (query) => {
  if (query.startDate || query.endDate) {
    if (!DATE_RE.test(String(query.startDate || "")) || !DATE_RE.test(String(query.endDate || ""))) return null;
    return { since: istDayStart(query.startDate), until: istDayEnd(query.endDate) };
  }
  const days = Math.min(Math.max(parseInt(query.days, 10) || 30, 1), 366);
  return { since: istDayStart(istDaysAgoString(days - 1)), until: istDayEnd(istTodayString()) };
};

const customerOf = (user, piiAllowed, fallback = {}) => {
  const name = user?.name || fallback.name || "";
  const base = { id: user ? String(user._id) : null, name };
  if (!piiAllowed) return base;
  return { ...base, email: user?.email || "", mobile: user?.mobile || fallback.mobile || "" };
};

const rupees = (paise) => paise / 100;

const page = (rows, { exporting, pageNo, limit }) => {
  const total = rows.length;
  const slice = exporting ? rows.slice(0, EXPORT_CAP) : rows.slice((pageNo - 1) * limit, pageNo * limit);
  return {
    rows: slice,
    total,
    page: exporting ? 1 : pageNo,
    limit: exporting ? slice.length : limit,
    totalPages: exporting ? 1 : Math.max(1, Math.ceil(total / limit)),
    truncated: exporting && total > EXPORT_CAP,
  };
};

const revenueDetails = async ({ range, query, piiAllowed }) => {
  const { lines } = await computeRevenue({ ...range, includeLines: true });

  const userIds = [...new Set(lines.map((l) => l.userId).filter(Boolean))];
  const users = await User.find({ _id: { $in: userIds } }).select("name email mobile").lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));

  let rows = lines.map((line) => ({
    id: line.id,
    kind: line.kind,
    orderId: line.orderId || null,
    saleId: line.saleId || null,
    date: line.date,
    customer: customerOf(userById.get(line.userId), piiAllowed, {
      name: line.customerName || (line.kind === "pos" ? "Walk-in" : ""),
      mobile: line.customerMobile,
    }),
    paise: line.paise,
  }));

  if (query.type) rows = rows.filter((row) => row.kind === query.type);

  const search = String(query.search || "").trim().toLowerCase().slice(0, 100);
  if (search) {
    rows = rows.filter((row) => {
      const ids = [row.orderId, row.saleId].filter(Boolean).map((id) => id.toLowerCase());
      if (ids.some((id) => id.includes(search))) return true;
      const c = row.customer;
      const fields = [c.name, ...(piiAllowed ? [c.email, c.mobile] : [])];
      return fields.some((value) => String(value || "").toLowerCase().includes(search));
    });
  }

  const direction = query.order === "asc" ? 1 : -1;
  const byAmount = query.sort === "amount";
  rows.sort((a, b) => {
    const diff = byAmount ? a.paise.net - b.paise.net : new Date(a.date) - new Date(b.date);
    return (diff || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) * direction;
  });

  const netPaise = rows.reduce((sum, row) => sum + row.paise.net, 0);
  const salesCount = rows.filter((row) => row.kind !== "refund").length;
  const totals = {
    net: rupees(netPaise),
    salesCount,
    aov: salesCount > 0 ? rupees(netPaise) / salesCount : 0,
  };

  const shaped = rows.map(({ paise, ...row }) => ({
    ...row,
    sales: rupees(paise.sales),
    delivery: rupees(paise.delivery),
    discount: rupees(paise.discount),
    net: rupees(paise.net),
  }));
  return { shaped, totals };
};

// SC-3a: the item lines behind a "Top Selling Products" or "Revenue by
// Category" row -- computeSoldItems is the very calculation those sections
// use, over the same sold orders, so the totals match the row exactly.
const itemDetails = async ({ range, query, piiAllowed, productId, categoryId }) => {
  const { soldOrderIds } = await computeRevenue(range);
  const { lines } = await computeSoldItems(soldOrderIds);
  let rows = soldItemLinesFor(lines, { productId, categoryId });

  const userIds = [...new Set(rows.map((l) => l.userId).filter(Boolean))];
  const users = await User.find({ _id: { $in: userIds } }).select("name email mobile").lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));
  rows = rows.map((line) => ({ ...line, customer: customerOf(userById.get(line.userId), piiAllowed) }));

  const search = String(query.search || "").trim().toLowerCase().slice(0, 100);
  if (search) {
    rows = rows.filter((row) => {
      if (row.orderId.toLowerCase().includes(search)) return true;
      if (row.productName.toLowerCase().includes(search)) return true;
      const c = row.customer;
      return [c.name, ...(piiAllowed ? [c.email, c.mobile] : [])].some((v) => String(v || "").toLowerCase().includes(search));
    });
  }

  const direction = query.order === "asc" ? 1 : -1;
  const byAmount = query.sort === "amount";
  rows.sort((a, b) => {
    const diff = byAmount ? a.lineTotal - b.lineTotal : new Date(a.date) - new Date(b.date);
    return (diff || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) * direction;
  });

  const totals = {
    revenue: rows.reduce((sum, row) => sum + row.lineTotal, 0),
    units: rows.reduce((sum, row) => sum + row.quantity, 0),
  };
  const shaped = rows.map((row) => ({
    id: row.id,
    orderId: row.orderId,
    date: row.date,
    customer: row.customer,
    productName: row.productName,
    quantity: row.quantity,
    unitPrice: row.unitPrice,
    lineTotal: row.lineTotal,
  }));
  return { shaped, totals };
};

const orderDetails = async ({ range, query, piiAllowed, exporting, pageNo, limit }) => {
  const match = { createdAt: { $gte: range.since, $lte: range.until } };
  if (query.status) match.orderStatus = query.status;

  const search = String(query.search || "").trim().slice(0, 100);
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    const userOr = [{ name: pattern }, ...(piiAllowed ? [{ email: pattern }, { mobile: pattern }] : [])];
    const users = await User.find({ $or: userOr }).select("_id").limit(2000).lean();
    match.$or = [
      { user: { $in: users.map((u) => u._id) } },
      { $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: escapeRegex(search), options: "i" } } },
    ];
  }

  const direction = query.order === "asc" ? 1 : -1;
  const sort = query.sort === "amount" ? { totalPrice: direction, _id: direction } : { createdAt: direction, _id: direction };
  const skip = exporting ? 0 : (pageNo - 1) * limit;
  const take = exporting ? EXPORT_CAP : limit;

  const [docs, total] = await Promise.all([
    Order.find(match)
      .sort(sort)
      .skip(skip)
      .limit(take)
      .select("user createdAt orderStatus paymentMethod isPaid totalPrice isActive shippingAddress.fullName")
      .populate("user", "name email mobile")
      .lean(),
    Order.countDocuments(match),
  ]);

  const rows = docs.map((order) => ({
    id: String(order._id),
    orderId: String(order._id),
    date: order.createdAt,
    customer: customerOf(order.user, piiAllowed, { name: order.shippingAddress?.fullName || "" }),
    status: order.orderStatus,
    paymentMethod: order.paymentMethod || "",
    isPaid: order.isPaid === true,
    isActive: order.isActive !== false,
    total: order.totalPrice,
  }));
  return {
    rows,
    total,
    page: exporting ? 1 : pageNo,
    limit: exporting ? rows.length : limit,
    totalPages: exporting ? 1 : Math.max(1, Math.ceil(total / limit)),
    truncated: exporting && total > EXPORT_CAP,
    totals: { count: total },
  };
};

export const getSalesDetails = async (req, res) => {
  try {
    const metric = String(req.query.metric || "");
    if (metric !== "revenue" && metric !== "orders" && metric !== "items") {
      return res.status(400).json({ success: false, message: "Unknown metric" });
    }
    const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
    if (!PAGE_SIZES.has(limit)) {
      return res.status(400).json({ success: false, message: "Rows per page must be 25, 50 or 100" });
    }
    if (req.query.type && !TYPES.has(String(req.query.type))) {
      return res.status(400).json({ success: false, message: "Type must be online, pos or refund" });
    }
    if (req.query.productId && !OBJECT_ID_RE.test(String(req.query.productId))) {
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }
    if (req.query.categoryId && req.query.categoryId !== "none" && !OBJECT_ID_RE.test(String(req.query.categoryId))) {
      return res.status(400).json({ success: false, message: "Invalid category ID" });
    }
    if (req.query.status && !STATUSES.has(String(req.query.status))) {
      return res.status(400).json({ success: false, message: "Unknown order status" });
    }
    const range = parseRange(req.query);
    if (!range) {
      return res.status(400).json({ success: false, message: "Dates must be YYYY-MM-DD" });
    }

    const exporting = req.query.export === "1" || req.query.export === "true";
    const pageNo = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const piiAllowed = hasPermission(req.user, "customers");
    const orderLinks = hasPermission(req.user, "orders");
    const query = {
      type: req.query.type ? String(req.query.type) : "",
      status: req.query.status ? String(req.query.status) : "",
      search: req.query.search,
      sort: req.query.sort,
      order: req.query.order,
    };

    let body;
    if (metric === "revenue") {
      const { shaped, totals } = await revenueDetails({ range, query, piiAllowed });
      body = { ...page(shaped, { exporting, pageNo, limit }), totals };
    } else if (metric === "items") {
      const { shaped, totals } = await itemDetails({
        range,
        query,
        piiAllowed,
        productId: req.query.productId ? String(req.query.productId).toLowerCase() : "",
        categoryId: req.query.categoryId ? String(req.query.categoryId).toLowerCase() : "",
      });
      body = { ...page(shaped, { exporting, pageNo, limit }), totals };
    } else {
      body = await orderDetails({ range, query, piiAllowed, exporting, pageNo, limit });
    }

    res.status(200).json({ success: true, metric, piiAllowed, orderLinks, ...body });
  } catch (error) {
    console.error("Sales details error:", error?.name || "Error");
    res.status(500).json({ success: false, message: "Unable to load sales details" });
  }
};

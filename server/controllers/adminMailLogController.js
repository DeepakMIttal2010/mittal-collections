import mongoose from "mongoose";
import MailLog from "../models/MailLog.js";
import Notification from "../models/Notification.js";
import Order from "../models/Order.js";
import User from "../models/User.js";
import { MAIL_TYPES, MAIL_SKIP_REASONS } from "../utils/mailTypes.js";
import { istDayStart, istDayEnd } from "../utils/istDate.js";
import { normalizeWhatsappPhone } from "../utils/whatsappPhone.js";

// A2 Communication History (owner-approved design 2026-12-06): read-only,
// Full Admin only (see routes/adminRoutes.js). There is deliberately no
// create / update / delete endpoint. Rows carry only what an admin needs --
// never the email body, the provider's ids, the sender or the source.

const PAGE_LIMITS = [25, 50, 100];
const DEFAULT_LIMIT = 25;
const MAX_PAGE = 100000;
const EXPORT_MAX_ROWS = 5000;
const STATUSES = ["accepted", "failed", "skipped"];
const AUDIENCES = ["customer", "admin", "all"];
const MAX_TEXT = 100;
const MAX_MATCHED_USERS = 200;
const MAX_MATCHED_ORDERS = 200;

class BadRequestError extends Error {}
const bad = (message) => {
  throw new BadRequestError(message);
};

// One plain string per parameter: an array (?a=1&a=2) or an object
// (?a[$ne]=1) is refused, so a query operator can never reach MongoDB.
const text = (query, key, max = MAX_TEXT) => {
  const value = query[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") bad(`Invalid ${key}`);
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (trimmed.length > max) bad(`Invalid ${key}`);
  return trimmed;
};

const oneOf = (query, key, allowed) => {
  const value = text(query, key);
  if (value === undefined) return undefined;
  if (!allowed.includes(value)) bad(`Invalid ${key}`);
  return value;
};

const objectId = (query, key) => {
  const value = text(query, key);
  if (value === undefined) return undefined;
  if (!/^[0-9a-f]{24}$/i.test(value) || !mongoose.isValidObjectId(value)) bad(`Invalid ${key}`);
  return new mongoose.Types.ObjectId(value);
};

const calendarDay = (query, key) => {
  const value = text(query, key);
  if (value === undefined) return undefined;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  const valid = parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  if (!valid) bad(`Invalid ${key}`);
  return value;
};

// Only the filters each endpoint documents are accepted; anything else
// (including operator-looking keys such as "status[$ne]") is refused.
const MAIL_LOG_PARAMS = ["customer", "customerId", "from", "to", "type", "status", "reasonCode", "order", "audience", "page", "limit"];
const NOTIFICATION_PARAMS = ["customerId", "type", "isRead", "page", "limit"];
const onlyKnownParams = (query, allowed) => {
  for (const key of Object.keys(query)) {
    if (!allowed.includes(key)) bad(`Unknown parameter: ${key.slice(0, 40)}`);
  }
};

const paging = (query) => {
  const pageText = text(query, "page");
  const limitText = text(query, "limit");
  let page = 1;
  let limit = DEFAULT_LIMIT;
  if (pageText !== undefined) {
    if (!/^\d{1,6}$/.test(pageText)) bad("Invalid page");
    page = Number(pageText);
    if (page < 1 || page > MAX_PAGE) bad("Invalid page");
  }
  if (limitText !== undefined) {
    if (!/^\d{1,3}$/.test(limitText) || !PAGE_LIMITS.includes(Number(limitText))) bad("Invalid limit");
    limit = Number(limitText);
  }
  return { page, limit };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const shortRef = (id) => String(id).slice(-8).toUpperCase();

// The mail-log filter shared by the list and the export.
const buildMailFilter = async (query) => {
  onlyKnownParams(query, MAIL_LOG_PARAMS);
  const and = [];

  const customerId = objectId(query, "customerId");
  if (customerId) and.push({ user: customerId });

  const customer = text(query, "customer");
  if (customer) {
    const pattern = new RegExp(escapeRegex(customer), "i");
    const users = await User.find({ $or: [{ name: pattern }, { email: pattern }] })
      .select("_id")
      .limit(MAX_MATCHED_USERS)
      .lean();
    and.push({ $or: [{ user: { $in: users.map((u) => u._id) } }, { recipient: pattern }] });
  }

  const from = calendarDay(query, "from");
  const to = calendarDay(query, "to");
  if (from && to && from > to) bad("From date is after To date");
  if (from || to) {
    const range = {};
    if (from) range.$gte = istDayStart(from);
    if (to) range.$lte = istDayEnd(to);
    and.push({ createdAt: range });
  }

  const type = oneOf(query, "type", MAIL_TYPES);
  if (type) and.push({ type });

  const status = oneOf(query, "status", STATUSES);
  if (status) and.push({ status });

  const reasonCode = oneOf(query, "reasonCode", MAIL_SKIP_REASONS);
  if (reasonCode) and.push({ reasonCode });

  const order = text(query, "order");
  if (order) {
    if (/^[0-9a-f]{24}$/i.test(order)) {
      and.push({ order: new mongoose.Types.ObjectId(order) });
    } else if (/^[0-9a-f]{8}$/i.test(order)) {
      // The admin screens show only the last 8 characters of an order id.
      const orders = await Order.find({
        $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: `${order}$`, options: "i" } },
      })
        .select("_id")
        .limit(MAX_MATCHED_ORDERS)
        .lean();
      and.push({ order: { $in: orders.map((o) => o._id) } });
    } else {
      bad("Invalid order");
    }
  }

  // Copies sent to the owner's own mailbox are hidden unless asked for.
  const audience = oneOf(query, "audience", AUDIENCES) || "customer";
  if (audience !== "all") and.push({ audience });

  return and.length ? { $and: and } : {};
};

// WhatsApp click-to-chat (Full Admin screens only): the customer's WhatsApp-ready
// number and language, or null (the owner's own copies, a guest address, or
// no usable mobile). The raw mobile is never a row field and never in the CSV.
const whatsappFor = (doc) => {
  if (!doc.user || doc.audience === "admin") return null;
  const phone = normalizeWhatsappPhone(doc.user.mobile);
  if (!phone) return null;
  return { phone, language: doc.user.preferredLanguage === "hi" ? "hi" : "en" };
};

const toRow = (doc) => ({
  id: String(doc._id),
  createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
  customer: doc.user ? { id: String(doc.user._id), name: doc.user.name || "", email: doc.user.email || "" } : null,
  recipient: doc.recipient ?? null,
  audience: doc.audience,
  type: doc.type,
  subject: doc.subject || "",
  order: doc.order ? { id: String(doc.order), ref: shortRef(doc.order) } : null,
  status: doc.status,
  reasonCode: doc.reasonCode || null,
  notice: doc.notice || null,
  failureReason: doc.failureReason || null,
  whatsapp: whatsappFor(doc),
});

const failure = (res, error, label) => {
  if (error instanceof BadRequestError) {
    return res.status(400).json({ success: false, message: error.message });
  }
  console.error(label, { error: error?.name || "Error" });
  return res.status(500).json({ success: false, message: "Could not load the data" });
};

export const getMailLogs = async (req, res) => {
  try {
    const filter = await buildMailFilter(req.query);
    const { page, limit } = paging(req.query);

    const [docs, total] = await Promise.all([
      MailLog.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate({ path: "user", select: "name email mobile preferredLanguage" })
        .lean(),
      MailLog.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      items: docs.map(toRow),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    return failure(res, error, "ADMIN_MAIL_LOG_LIST_FAILED");
  }
};

// ---- CSV export ----
const STATUS_LABEL = { accepted: "Sent / Accepted", failed: "Failed", skipped: "Skipped" };

// A cell that a spreadsheet would run as a formula is written as text.
const csvCell = (value) => {
  let cell = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
};

const istStamp = (iso) => new Date(new Date(iso).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 16).replace("T", " ");

const CSV_HEADER = ["Date (IST)", "Customer", "Customer Email", "Sent To", "Audience", "Email Type", "Subject", "Order", "Status", "Reason"];

export const exportMailLogs = async (req, res) => {
  try {
    const filter = await buildMailFilter(req.query);

    const docs = await MailLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(EXPORT_MAX_ROWS + 1)
      .populate({ path: "user", select: "name email" })
      .lean();
    const truncated = docs.length > EXPORT_MAX_ROWS;

    const lines = [CSV_HEADER.map(csvCell).join(",")];
    for (const doc of docs.slice(0, EXPORT_MAX_ROWS)) {
      const row = toRow(doc);
      lines.push(
        [
          istStamp(row.createdAt),
          row.customer?.name,
          row.customer?.email,
          row.recipient,
          row.audience,
          row.type,
          row.subject,
          row.order?.ref,
          STATUS_LABEL[row.status] || row.status,
          row.status === "skipped" ? row.reasonCode : row.failureReason,
        ]
          .map(csvCell)
          .join(","),
      );
    }

    const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="mail-log-${today}.csv"`);
    res.setHeader("X-Export-Truncated", truncated ? "true" : "false");
    res.setHeader("Access-Control-Expose-Headers", "X-Export-Truncated, Content-Disposition");
    return res.status(200).send(`${lines.join("\n")}\n`);
  } catch (error) {
    return failure(res, error, "ADMIN_MAIL_LOG_EXPORT_FAILED");
  }
};

// ---- A customer's in-site (bell) notifications, read-only ----
export const getCustomerNotifications = async (req, res) => {
  try {
    onlyKnownParams(req.query, NOTIFICATION_PARAMS);
    const customerId = objectId(req.query, "customerId");
    if (!customerId) bad("customerId is required");

    const type = oneOf(req.query, "type", Notification.schema.path("type").enumValues);
    const isRead = oneOf(req.query, "isRead", ["true", "false"]);
    const { page, limit } = paging(req.query);

    const customer = await User.findById(customerId).select("name email").lean();
    if (!customer) return res.status(404).json({ success: false, message: "Customer not found" });

    const filter = { user: customerId };
    if (type) filter.type = type;
    if (isRead) filter.isRead = isRead === "true";

    const [docs, total] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      customer: { id: String(customer._id), name: customer.name || "", email: customer.email || "" },
      items: docs.map((n) => ({
        id: String(n._id),
        createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : n.createdAt,
        type: n.type,
        title: n.title,
        message: n.message || "",
        isRead: Boolean(n.isRead),
        link: n.link || "",
      })),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    return failure(res, error, "ADMIN_CUSTOMER_NOTIFICATIONS_FAILED");
  }
};

// ---- Customer search for the Communication History pickers ----
// A2 UI follow-up (owner-approved 2026-12-07): replaces downloading the whole
// customer list. ?q= gives up to 8 suggestions by name or email; ?id= gives
// that one customer (a link such as ?customerId= needs the name). Customers
// only, and only id, name and email are returned.
// ?recent=1 (owner-approved 2026-12-07, "click to see customers"; the owner
// then asked for ALL customers, not just 8): every customer, in this order:
// those with an email ATTEMPTED (accepted or failed, never a skipped record)
// in the last 90 days, latest email first; then the other customers A-Z.
// Nobody twice; customers only. A safety ceiling keeps the list (and the
// page) from growing without limit as the shop grows.
const CUSTOMER_SEARCH_PARAMS = ["q", "id", "recent"];
const CUSTOMER_SEARCH_MIN = 2;
const CUSTOMER_SUGGESTIONS = 8; // typed searches
const CUSTOMER_LIST_CEILING = 500; // the click-to-see list
const RECENT_EMAIL_DAYS = 90;

const customerRow = (customer) => ({
  id: String(customer._id),
  name: customer.name || "",
  email: customer.email || "",
});

export const searchCustomers = async (req, res) => {
  try {
    onlyKnownParams(req.query, CUSTOMER_SEARCH_PARAMS);
    const q = text(req.query, "q");
    const customerId = objectId(req.query, "id");
    const recent = text(req.query, "recent");
    if (recent !== undefined && recent !== "1") bad("Invalid recent");

    const given = [q, customerId, recent].filter((value) => value !== undefined).length;
    if (given !== 1) bad("Give exactly one of q, id or recent");

    if (recent) {
      const since = new Date(Date.now() - RECENT_EMAIL_DAYS * 24 * 60 * 60 * 1000);
      const lastEmails = await MailLog.aggregate([
        { $match: { user: { $ne: null }, status: { $in: ["accepted", "failed"] }, createdAt: { $gte: since } } },
        { $group: { _id: "$user", lastEmailAt: { $max: "$createdAt" } } },
        { $sort: { lastEmailAt: -1, _id: 1 } },
        { $limit: CUSTOMER_LIST_CEILING },
      ]);

      const emailedCustomers = lastEmails.length
        ? await User.find({ _id: { $in: lastEmails.map((row) => row._id) }, role: "user" }).select("name email").lean()
        : [];
      const byId = new Map(emailedCustomers.map((customer) => [String(customer._id), customer]));
      let list = lastEmails.map((row) => byId.get(String(row._id))).filter(Boolean).slice(0, CUSTOMER_LIST_CEILING);

      if (list.length < CUSTOMER_LIST_CEILING) {
        const fill = await User.find({ role: "user", _id: { $nin: list.map((customer) => customer._id) } })
          .sort({ name: 1, _id: 1 })
          .limit(CUSTOMER_LIST_CEILING - list.length)
          .select("name email")
          .lean();
        list = [...list, ...fill];
      }

      return res.status(200).json({ success: true, items: list.map(customerRow) });
    }

    if (customerId) {
      const customer = await User.findOne({ _id: customerId, role: "user" }).select("name email").lean();
      if (!customer) return res.status(404).json({ success: false, message: "Customer not found" });
      return res.status(200).json({ success: true, items: [customerRow(customer)] });
    }

    if (q.length < CUSTOMER_SEARCH_MIN) bad(`q must be at least ${CUSTOMER_SEARCH_MIN} characters`);

    const pattern = new RegExp(escapeRegex(q), "i");
    const customers = await User.find({ role: "user", $or: [{ name: pattern }, { email: pattern }] })
      .sort({ name: 1, _id: 1 })
      .limit(CUSTOMER_SUGGESTIONS)
      .select("name email")
      .lean();

    return res.status(200).json({ success: true, items: customers.map(customerRow) });
  } catch (error) {
    return failure(res, error, "ADMIN_CUSTOMER_SEARCH_FAILED");
  }
};

import BusinessEnquiry from "../models/BusinessEnquiry.js";
import { sendEmail } from "../config/mailer.js";
import { escapeHtml } from "../utils/escapeHtml.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import {
  BUSINESS_CATEGORIES,
  ENQUIRY_TYPES,
  STATUSES,
  SELLER_BUSINESS_TYPES,
  YES_NO,
  PRIVACY_NOTICE_VERSION,
  MIN_FILL_MS,
  MAX_FILL_MS,
  isValidRequestId,
  isValidEmail,
  normaliseMobile,
  cleanLine,
  cleanText,
  generateReferenceNo,
  hashEnquiryIp,
} from "../utils/businessEnquiryConfig.js";

// ---------------------------------------------------------------------------
// Index readiness (T1): never accept an enquiry until the unique indexes on
// referenceNo / requestId are confirmed, otherwise duplicates could slip in.
// ---------------------------------------------------------------------------
let indexReady = null;

const ensureIndexes = () => {
  if (!indexReady) {
    indexReady = BusinessEnquiry.init().catch((error) => {
      indexReady = null; // allow a retry on the next request
      throw error;
    });
  }
  return indexReady;
};

export const __resetIndexReadyForTests = () => {
  indexReady = null;
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
const bad = (message) => ({ error: message });

const requiredLine = (value, label, max) => {
  const v = cleanLine(value);
  if (v === null || !v) return bad(`${label} is required`);
  if (v.length > max) return bad(`${label} is too long`);
  return { value: v };
};

const optionalLine = (value, label, max) => {
  if (value === undefined || value === null || value === "") return { value: "" };
  const v = cleanLine(value);
  if (v === null) return bad(`${label} is invalid`);
  if (v.length > max) return bad(`${label} is too long`);
  return { value: v };
};

const validateDetails = (type, raw) => {
  if (raw === undefined || raw === null) return { value: {} };
  if (typeof raw !== "object" || Array.isArray(raw)) return bad("Details are invalid");
  const out = {};
  const line = (key, max) => {
    const r = optionalLine(raw[key], key, max);
    if (r.error) return r;
    if (r.value) out[key] = r.value;
    return {};
  };
  const choice = (key, allowed) => {
    const v = raw[key];
    if (v === undefined || v === null || v === "") return {};
    if (typeof v !== "string" || !allowed.includes(v)) return bad(`${key} is invalid`);
    out[key] = v;
    return {};
  };
  const steps =
    type === "WEBSITE"
      ? [choice("hasWebsite", YES_NO), choice("hasDomain", YES_NO), line("approxProducts", 50), line("requirements", 500)]
      : [line("productCategory", 100), line("approxProducts", 50), choice("businessType", SELLER_BUSINESS_TYPES)];
  const failed = steps.find((s) => s.error);
  return failed ? failed : { value: out };
};

const validateSubmission = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Invalid request");

  if (!isValidRequestId(body.requestId)) return bad("Invalid request");
  if (body.consent !== true) return bad("Please accept the privacy notice to continue");

  if (typeof body.enquiryType !== "string" || !ENQUIRY_TYPES.includes(body.enquiryType)) {
    return bad("Please choose an enquiry type");
  }
  if (typeof body.businessCategory !== "string" || !BUSINESS_CATEGORIES.includes(body.businessCategory)) {
    return bad("Please choose a business category");
  }

  const name = requiredLine(body.name, "Name", 100);
  if (name.error) return name;
  const businessName = requiredLine(body.businessName, "Business name", 150);
  if (businessName.error) return businessName;
  const city = requiredLine(body.city, "City", 80);
  if (city.error) return city;
  const state = requiredLine(body.state, "State", 80);
  if (state.error) return state;

  const mobile = normaliseMobile(body.mobile);
  if (!mobile) return bad("Please enter a valid 10-digit mobile number");

  let email = "";
  if (body.email !== undefined && body.email !== null && body.email !== "") {
    const e = cleanLine(body.email);
    if (e === null || !isValidEmail(e)) return bad("Please enter a valid email address");
    email = e.toLowerCase();
  }

  const categoryOther = optionalLine(body.businessCategoryOther, "Category", 100);
  if (categoryOther.error) return categoryOther;

  const descriptionText = cleanText(body.description);
  if (descriptionText === null || !descriptionText) return bad("Please describe your business");
  if (descriptionText.length > 1000) return bad("Business description is too long");

  let message = "";
  if (body.message !== undefined && body.message !== null && body.message !== "") {
    const m = cleanText(body.message);
    if (m === null) return bad("Message is invalid");
    if (m.length > 1000) return bad("Message is too long");
    message = m;
  }

  const details = validateDetails(body.enquiryType, body.details);
  if (details.error) return details;

  return {
    value: {
      requestId: body.requestId.toLowerCase(),
      name: name.value,
      mobile,
      businessName: businessName.value,
      email,
      city: city.value,
      state: state.value,
      businessCategory: body.businessCategory,
      businessCategoryOther: categoryOther.value,
      enquiryType: body.enquiryType,
      description: descriptionText,
      message,
      details: details.value,
      lang: body.lang === "hi" ? "hi" : "en",
    },
  };
};

// ---------------------------------------------------------------------------
// Owner alert email. Fixed subject (system-made reference only); every user
// field is HTML-escaped. Never awaited by the request; outcome is recorded on
// the record. Logs carry only the reference number and the error type.
// ---------------------------------------------------------------------------
const row = (label, value) =>
  value
    ? `<tr><td style="padding:4px 12px 4px 0;color:#555"><b>${escapeHtml(label)}</b></td><td style="padding:4px 0">${escapeHtml(value).replace(/\r?\n/g, "<br>")}</td></tr>`
    : "";

const buildOwnerEmail = (doc) => {
  const typeLabel = doc.enquiryType === "WEBSITE" ? "Own E-Commerce website" : "Sell on Mittal Collections";
  const d = doc.details || {};
  const html = `
    <h3>New business enquiry — ${escapeHtml(doc.referenceNo)}</h3>
    <table>
      ${row("Type", typeLabel)}
      ${row("Name", doc.name)}
      ${row("Mobile", doc.mobile)}
      ${row("Email", doc.email)}
      ${row("Business", doc.businessName)}
      ${row("Category", doc.businessCategoryOther ? `${doc.businessCategory} (${doc.businessCategoryOther})` : doc.businessCategory)}
      ${row("City / State", `${doc.city}, ${doc.state}`)}
      ${row("About the business", doc.description)}
      ${row("Message", doc.message)}
      ${row("Has website", d.hasWebsite)}
      ${row("Has domain", d.hasDomain)}
      ${row("Product category", d.productCategory)}
      ${row("Approx. products", d.approxProducts)}
      ${row("Business type", d.businessType)}
      ${row("Requirements", d.requirements)}
    </table>
    <p>Open the Admin panel → Business Enquiries to follow up.</p>`;
  return { subject: `New business enquiry — ${doc.referenceNo}`, html };
};

const notifyOwner = async (doc) => {
  const to = process.env.ADMIN_NOTIFICATION_EMAIL;
  const mark = (status, errorType = "") =>
    BusinessEnquiry.updateOne(
      { _id: doc._id },
      { $set: { "notification.status": status, "notification.at": new Date(), "notification.errorType": errorType } },
    );
  try {
    if (!to) {
      await mark("skipped", "NoRecipient");
      return;
    }
    const { subject, html } = buildOwnerEmail(doc);
    await sendEmail({ to, subject, html, meta: { type: "admin_business_enquiry" } });
    await mark("sent");
  } catch (error) {
    console.error(`Business enquiry ${doc.referenceNo}: owner email failed (${error?.name || "Error"})`);
    await mark("failed", String(error?.name || "Error").slice(0, 60)).catch(() => {});
  }
};

// ---------------------------------------------------------------------------
// Public: submit
// ---------------------------------------------------------------------------
export const submitEnquiry = async (req, res) => {
  try {
    const body = req.body;

    // Honeypot: bots fill the hidden field. Pretend success, store nothing.
    if (body && typeof body === "object" && body.website) {
      return res.status(201).json({ success: true, referenceNo: generateReferenceNo() });
    }

    const parsed = validateSubmission(body);
    if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });

    const startedAt = Number(body.startedAt);
    const age = Date.now() - startedAt;
    if (!Number.isFinite(startedAt) || age < MIN_FILL_MS || age > MAX_FILL_MS) {
      return res.status(400).json({ success: false, message: "Please try submitting the form again" });
    }

    try {
      await ensureIndexes();
    } catch {
      console.error("Business enquiry: index check failed");
      return res.status(503).json({ success: false, message: "Service is busy. Please try again shortly." });
    }

    const data = parsed.value;

    // Idempotency: a retry / double-click carrying the same requestId gets the
    // same reference back (it is the caller's own request) and no new record.
    const existing = await BusinessEnquiry.findOne({ requestId: data.requestId }).select("referenceNo").lean();
    if (existing) return res.status(200).json({ success: true, referenceNo: existing.referenceNo });

    // Admin-only hint, never shown publicly.
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const earlier = await BusinessEnquiry.findOne({ mobile: data.mobile, createdAt: { $gte: since } })
      .sort({ createdAt: -1 })
      .select("_id")
      .lean();

    const now = new Date();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const doc = await BusinessEnquiry.create({
          ...data,
          referenceNo: generateReferenceNo(now),
          status: "New",
          statusHistory: [{ from: null, to: "New", by: null, byName: "system", at: now }],
          consent: { accepted: true, at: now, noticeVersion: PRIVACY_NOTICE_VERSION },
          possibleDuplicateOf: earlier?._id || null,
          ipHash: hashEnquiryIp(req.ip),
        });
        notifyOwner(doc);
        return res.status(201).json({ success: true, referenceNo: doc.referenceNo });
      } catch (error) {
        if (error?.code !== 11000) throw error;
        if (error.keyPattern?.requestId) {
          const winner = await BusinessEnquiry.findOne({ requestId: data.requestId }).select("referenceNo").lean();
          if (winner) return res.status(200).json({ success: true, referenceNo: winner.referenceNo });
        }
        // referenceNo collision: loop and draw a new one.
      }
    }
    throw new Error("Could not allocate a reference number");
  } catch {
    console.error("Business enquiry submit failed");
    return res.status(500).json({ success: false, message: "Something went wrong. Please try again." });
  }
};

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
const str = (v) => (typeof v === "string" ? v.trim() : "");

const LIST_FIELDS =
  "referenceNo name businessName city state enquiryType status createdAt followUpDate possibleDuplicateOf notification.status";

export const listEnquiries = async (req, res) => {
  try {
    const q = req.query || {};
    const filter = {};

    const search = str(q.search).slice(0, 100);
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ name: rx }, { mobile: rx }, { businessName: rx }];
    }
    const type = str(q.type);
    if (ENQUIRY_TYPES.includes(type)) filter.enquiryType = type;
    const status = str(q.status);
    if (STATUSES.includes(status)) filter.status = status;
    const city = str(q.city).slice(0, 80);
    if (city) filter.city = new RegExp(`^${escapeRegex(city)}$`, "i");
    const state = str(q.state).slice(0, 80);
    if (state) filter.state = new RegExp(`^${escapeRegex(state)}$`, "i");

    const limit = Math.min(Math.max(parseInt(str(q.limit), 10) || 20, 1), 100);
    const page = Math.max(parseInt(str(q.page), 10) || 1, 1);

    const [rows, total] = await Promise.all([
      BusinessEnquiry.find(filter).select(LIST_FIELDS).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      BusinessEnquiry.countDocuments(filter),
    ]);

    const enquiries = rows.map((r) => ({
      ...r,
      notificationStatus: r.notification?.status || "pending",
      possibleDuplicate: Boolean(r.possibleDuplicateOf),
      notification: undefined,
      possibleDuplicateOf: undefined,
    }));

    res.json({ success: true, enquiries, total, page, pages: Math.max(Math.ceil(total / limit), 1) });
  } catch {
    console.error("Business enquiry list failed");
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const getEnquiry = async (req, res) => {
  try {
    const enquiry = await BusinessEnquiry.findById(req.params.id).select("-requestId").lean();
    if (!enquiry) return res.status(404).json({ success: false, message: "Enquiry not found" });
    res.json({ success: true, enquiry });
  } catch {
    console.error("Business enquiry detail failed");
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const updateEnquiry = async (req, res) => {
  try {
    const { status, followUpDate, expectedStatus } = req.body || {};
    const set = {};
    let nextStatus = null;

    if (status !== undefined) {
      if (typeof status !== "string" || !STATUSES.includes(status)) {
        return res.status(400).json({ success: false, message: "Invalid status" });
      }
      nextStatus = status;
    }
    if (followUpDate !== undefined) {
      if (followUpDate === null || followUpDate === "") set.followUpDate = null;
      else {
        const d = typeof followUpDate === "string" ? new Date(followUpDate) : null;
        if (!d || Number.isNaN(d.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid follow-up date" });
        }
        set.followUpDate = d;
      }
    }
    if (nextStatus === null && !("followUpDate" in set)) {
      return res.status(400).json({ success: false, message: "Nothing to update" });
    }

    const current = await BusinessEnquiry.findById(req.params.id).select("status").lean();
    if (!current) return res.status(404).json({ success: false, message: "Enquiry not found" });

    const update = {};
    const filter = { _id: req.params.id };

    if (nextStatus !== null && nextStatus !== current.status) {
      // Status and its history entry change in ONE atomic update; the filter
      // also pins the status we believe it has, so a concurrent change loses
      // with a 409 instead of writing a wrong "from".
      const from = typeof expectedStatus === "string" ? expectedStatus : current.status;
      filter.status = from;
      set.status = nextStatus;
      update.$push = {
        statusHistory: { from, to: nextStatus, by: req.user._id, byName: req.user.name || "", at: new Date() },
      };
    }
    update.$set = set;

    const updated = await BusinessEnquiry.findOneAndUpdate(filter, update, { returnDocument: "after" })
      .select("status followUpDate")
      .lean();
    if (!updated) {
      return res.status(409).json({ success: false, message: "This enquiry was just changed. Please refresh and try again." });
    }
    res.json({ success: true, status: updated.status, followUpDate: updated.followUpDate });
  } catch {
    console.error("Business enquiry update failed");
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const addNote = async (req, res) => {
  try {
    const text = cleanText(req.body?.text);
    if (!text) return res.status(400).json({ success: false, message: "Note cannot be empty" });
    if (text.length > 2000) return res.status(400).json({ success: false, message: "Note is too long" });

    const updated = await BusinessEnquiry.findByIdAndUpdate(
      req.params.id,
      { $push: { internalNotes: { text, by: req.user._id, byName: req.user.name || "", at: new Date() } } },
      { returnDocument: "after" },
    )
      .select("internalNotes")
      .lean();
    if (!updated) return res.status(404).json({ success: false, message: "Enquiry not found" });
    res.status(201).json({ success: true, internalNotes: updated.internalNotes });
  } catch {
    console.error("Business enquiry note failed");
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

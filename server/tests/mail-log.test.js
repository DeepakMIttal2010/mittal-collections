import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// A1 Mail Log (owner-approved design 2026-12-04, with review changes).
// Every email that goes through config/mailer.js sendEmail() leaves one
// MailLog record PER RECIPIENT of that one Brevo message:
//   sendId (one per sendEmail call), messageId (Brevo's id; null on failure),
//   recipient (lowercased), role to|bcc, audience customer|admin (admin =
//   listed in ADMIN_NOTIFICATION_EMAIL, decided on the server), type (from
//   meta.type, default "other"), user/order (meta.userId / meta.orderId),
//   status accepted|failed, failureReason (sanitized), source live|brevo_import,
//   subject (sanitized: emails, phone numbers and OTP-like codes masked,
//   max 200 characters). The email body is NEVER stored.
// Logging must never change the email flow: sendEmail does not wait for the
// log write, a log failure is reported as MAIL_LOG_WRITE_FAILED without any
// recipient/subject, and a Brevo failure still rejects exactly as before.
// Retention: TTL 1 year on createdAt.

import "./setup.js";
import { sendEmail } from "../config/mailer.js";

// Loaded inside the tests so each test fails on its own before the modules exist.
const loadModel = async () => (await import("../models/MailLog.js")).default;
const loadUtils = () => import("../utils/mailLog.js");

const ADMINS = "owner-a@example.com, owner-b@example.com";
let savedAdmins;
beforeEach(() => {
  savedAdmins = process.env.ADMIN_NOTIFICATION_EMAIL;
  process.env.ADMIN_NOTIFICATION_EMAIL = ADMINS;
});
afterEach(() => {
  process.env.ADMIN_NOTIFICATION_EMAIL = savedAdmins;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const brevoOk = (messageId = "<202612041200.11111111111@smtp-relay.mailin.fr>") =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ messageId }), text: async () => JSON.stringify({ messageId }) })));

const waitForLogs = async (MailLog, filter, count) =>
  vi.waitFor(
    async () => {
      const docs = await MailLog.find(filter).lean();
      expect(docs).toHaveLength(count);
      return docs;
    },
    { timeout: 4000, interval: 50 },
  );

describe("A1: one record per recipient of one Brevo message", () => {
  it("1. customer To + admin BCC -> 3 accepted records, same sendId and messageId, audience decided on the server", async () => {
    const MailLog = await loadModel();
    brevoOk("<msg-1@smtp-relay.mailin.fr>");
    const userId = new mongoose.Types.ObjectId();
    const orderId = new mongoose.Types.ObjectId();
    await sendEmail({
      to: "Customer.One@Example.com",
      bcc: ADMINS,
      subject: "Your order has shipped",
      html: "<p>hello</p>",
      meta: { type: "order_status", userId, orderId },
    });
    const docs = await waitForLogs(MailLog, {}, 3);
    expect(new Set(docs.map((d) => d.sendId)).size).toBe(1);
    expect(docs.every((d) => d.messageId === "<msg-1@smtp-relay.mailin.fr>")).toBe(true);
    const byRecipient = Object.fromEntries(docs.map((d) => [d.recipient, d]));
    expect(byRecipient["customer.one@example.com"]).toMatchObject({ role: "to", audience: "customer" });
    expect(byRecipient["owner-a@example.com"]).toMatchObject({ role: "bcc", audience: "admin" });
    expect(byRecipient["owner-b@example.com"]).toMatchObject({ role: "bcc", audience: "admin" });
    for (const d of docs) {
      expect(d).toMatchObject({ status: "accepted", type: "order_status", source: "live", subject: "Your order has shipped" });
      expect(String(d.user)).toBe(String(userId));
      expect(String(d.order)).toBe(String(orderId));
      expect(d.failureReason ?? null).toBeNull();
    }
  });

  it("2. an admin-only alert (admins in To) is audience admin, role to", async () => {
    const MailLog = await loadModel();
    brevoOk();
    await sendEmail({ to: ADMINS, subject: "New return request: Tulip", html: "<p>x</p>", meta: { type: "admin_return_new" } });
    const docs = await waitForLogs(MailLog, {}, 2);
    expect(docs.every((d) => d.audience === "admin" && d.role === "to")).toBe(true);
  });

  it("3. a call without meta is still logged, as type other", async () => {
    const MailLog = await loadModel();
    brevoOk();
    await sendEmail({ to: "someone@example.com", subject: "Hello", html: "<p>x</p>" });
    const [doc] = await waitForLogs(MailLog, {}, 1);
    expect(doc.type).toBe("other");
  });

  it("4. a Brevo reply without a usable messageId still logs accepted, with messageId null", async () => {
    const MailLog = await loadModel();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 201, text: async () => "" })));
    await sendEmail({ to: "someone@example.com", subject: "Hello", html: "<p>x</p>", meta: { type: "other" } });
    const [doc] = await waitForLogs(MailLog, {}, 1);
    expect(doc.status).toBe("accepted");
    expect(doc.messageId ?? null).toBeNull();
  });
});

describe("A1: Brevo failure", () => {
  it("5. every intended recipient gets a failed record; the caller still gets the same error as before", async () => {
    const MailLog = await loadModel();
    const secret = "xkeysib-0123456789abcdef0123456789abcdef0123456789abcdef";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, text: async () => `{"message":"Key not found ${secret}","code":"unauthorized"}` })));
    await expect(
      sendEmail({ to: "cust@example.com", bcc: ADMINS, subject: "Your order is confirmed", html: "<p>x</p>", meta: { type: "order_status" } }),
    ).rejects.toThrow(/^Brevo send failed \(401\)/);
    const docs = await waitForLogs(MailLog, {}, 3);
    for (const d of docs) {
      expect(d.status).toBe("failed");
      expect(d.messageId ?? null).toBeNull();
      expect(d.failureReason).toMatch(/401/);
      expect(d.failureReason.length).toBeLessThanOrEqual(200);
      expect(d.failureReason).not.toContain(secret);
    }

    // A long Brevo error (300+ characters, ordinary words) is still logged,
    // with the reason cut to 200 characters (Step 3 gap M28).
    const longBody = "quota exceeded for this account, please retry later; ".repeat(8);
    expect(longBody.length).toBeGreaterThan(300);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 429, text: async () => longBody })));
    await expect(sendEmail({ to: "long@example.com", subject: "s", html: "x", meta: { type: "other" } })).rejects.toThrow(/^Brevo send failed \(429\)/);
    const [longDoc] = await waitForLogs(MailLog, { recipient: "long@example.com" }, 1);
    expect(longDoc.status).toBe("failed");
    expect(longDoc.failureReason).toMatch(/429/);
    expect(longDoc.failureReason.length).toBeLessThanOrEqual(200);
  });

  it("6. a network error (no Brevo reply) is logged failed and rethrown unchanged", async () => {
    const MailLog = await loadModel();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("socket hang up"); }));
    await expect(sendEmail({ to: "cust@example.com", subject: "s", html: "x", meta: { type: "other" } })).rejects.toThrow("socket hang up");
    const [doc] = await waitForLogs(MailLog, {}, 1);
    expect(doc.status).toBe("failed");
  });
});

describe("A1: the log can never break or slow the email", () => {
  it("7. a failing log write: sendEmail still resolves, MAIL_LOG_WRITE_FAILED is reported without recipient or subject", async () => {
    const MailLog = await loadModel();
    brevoOk();
    vi.spyOn(MailLog, "insertMany").mockRejectedValue(new Error("db down"));
    vi.spyOn(MailLog, "create").mockRejectedValue(new Error("db down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      await expect(sendEmail({ to: "private-person@example.com", subject: "Secret subject 77", html: "x", meta: { type: "other" } })).resolves.toBeUndefined();
      await vi.waitFor(() => expect(errors.mock.calls.some((c) => String(c[0]).includes("MAIL_LOG_WRITE_FAILED"))).toBe(true), { timeout: 3000 });
      const logged = JSON.stringify(errors.mock.calls);
      expect(logged).not.toContain("private-person");
      expect(logged).not.toContain("Secret subject");
      await new Promise((r) => setTimeout(r, 50));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("8. a hanging log write does not delay the email", async () => {
    const MailLog = await loadModel();
    brevoOk();
    vi.spyOn(MailLog, "insertMany").mockReturnValue(new Promise(() => {}));
    vi.spyOn(MailLog, "create").mockReturnValue(new Promise(() => {}));
    const started = Date.now();
    await sendEmail({ to: "cust@example.com", subject: "s", html: "x", meta: { type: "other" } });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("9. database waits are bounded: the model buffers for at most 2 seconds", async () => {
    const MailLog = await loadModel();
    const bufferTimeout = MailLog.schema.get("bufferTimeoutMS");
    expect(bufferTimeout).toBeGreaterThan(0);
    expect(bufferTimeout).toBeLessThanOrEqual(2000);
  });
});

describe("A1: privacy", () => {
  it("10. no body is stored, and an OTP code never reaches the log", async () => {
    const MailLog = await loadModel();
    brevoOk();
    await sendEmail({
      to: "cust@example.com",
      subject: "Your Mittal Collections verification code",
      html: "<p>Your code is <b>482913</b>. Reset link: https://www.mittalcollections.com/reset?token=abc123def456</p>",
      meta: { type: "otp" },
    });
    const [doc] = await waitForLogs(MailLog, {}, 1);
    const stored = JSON.stringify(doc);
    for (const leak of ["482913", "reset?token", "abc123def456", "<p>", "Your code is"]) expect(stored).not.toContain(leak);
    for (const key of ["html", "htmlContent", "body", "text"]) expect(doc).not.toHaveProperty(key);
  });

  it("11. subject masking: emails, phone numbers, OTP-like codes and length", async () => {
    const { sanitizeSubject } = await loadUtils();
    expect(sanitizeSubject("[Ticket #ca7a66] call me on 9811100099")).not.toContain("9811100099");
    expect(sanitizeSubject("reach me +91 98111 00099 today")).not.toMatch(/98111|00099/);
    expect(sanitizeSubject("your code 482913")).not.toContain("482913");
    expect(sanitizeSubject("mail me at someone.private@gmail.com please")).not.toContain("someone.private@gmail.com");
    expect(sanitizeSubject("x".repeat(300)).length).toBeLessThanOrEqual(200);
    // Kept: order ids (hex), prices, short numbers.
    expect(sanitizeSubject("Action needed: order 6ae3756694c8e85b4a7f8670")).toContain("6ae3756694c8e85b4a7f8670");
    expect(sanitizeSubject("Price drop: Tulip is now ₹1,299")).toContain("₹1,299");
    expect(sanitizeSubject("[Ticket #ca7a66] Size 90 x 108")).toBe("[Ticket #ca7a66] Size 90 x 108");
  });
});

describe("A1: model rules", () => {
  it("12. allowed values only for status, source, role and audience", async () => {
    const MailLog = await loadModel();
    const base = { sendId: "s-1", recipient: "a@example.com", role: "to", audience: "customer", type: "other", status: "accepted", source: "live", subject: "s" };
    await expect(MailLog.create({ ...base, status: "sent-ish" })).rejects.toThrow();
    await expect(MailLog.create({ ...base, source: "manual" })).rejects.toThrow();
    await expect(MailLog.create({ ...base, role: "cc-ish" })).rejects.toThrow();
    await expect(MailLog.create({ ...base, audience: "everyone" })).rejects.toThrow();
  });

  it("13. no duplicates: sendId + recipient (case-insensitive) and messageId + recipient (only when messageId is set)", async () => {
    const MailLog = await loadModel();
    await MailLog.init();
    const base = { role: "to", audience: "customer", type: "other", status: "accepted", source: "live", subject: "s" };
    await MailLog.create({ ...base, sendId: "s-1", recipient: "Cust@Example.com" });
    const [stored] = await MailLog.find({ sendId: "s-1" }).lean();
    expect(stored.recipient).toBe("cust@example.com");
    await expect(MailLog.create({ ...base, sendId: "s-1", recipient: "CUST@example.com" })).rejects.toThrow(/duplicate key|E11000/);
    await MailLog.create({ ...base, sendId: "s-2", recipient: "x@example.com", messageId: "<m@x>" });
    await expect(MailLog.create({ ...base, sendId: "s-3", recipient: "x@example.com", messageId: "<m@x>" })).rejects.toThrow(/duplicate key|E11000/);
    // Failed sends have no messageId: many may share recipient without clashing.
    await MailLog.create({ ...base, status: "failed", sendId: "s-4", recipient: "y@example.com", messageId: null });
    await MailLog.create({ ...base, status: "failed", sendId: "s-5", recipient: "y@example.com", messageId: null });
    expect(await MailLog.countDocuments({ recipient: "y@example.com" })).toBe(2);
  });

  it("14. retention: TTL of one year on createdAt", async () => {
    const MailLog = await loadModel();
    const ttl = MailLog.schema.indexes().find(([fields, opts]) => fields.createdAt === 1 && opts?.expireAfterSeconds);
    expect(ttl?.[1].expireAfterSeconds).toBe(365 * 24 * 60 * 60);
  });
});

describe("A1: every production sendEmail call says what it is", () => {
  it("15. all production call sites pass meta.type from the known list (test files and the definition excluded)", async () => {
    const { MAIL_TYPES } = await loadUtils();
    const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..");
    const skip = new Set(["node_modules", "tests", "uploads", "scripts"]);
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          if (!skip.has(name)) walk(full);
        } else if (name.endsWith(".js")) files.push(full);
      }
    };
    walk(serverDir);
    const calls = [];
    for (const file of files) {
      const rel = relative(serverDir, file).replace(/\\/g, "/");
      if (rel === "config/mailer.js") continue;
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/\bsendEmail\(/g)) {
        let depth = 0;
        let end = m.index + "sendEmail".length;
        for (; end < src.length; end++) {
          if (src[end] === "(") depth++;
          else if (src[end] === ")" && --depth === 0) break;
        }
        const call = src.slice(m.index, end + 1);
        // Skip mentions in comments ("// ... sendEmail() ...") -- only real calls count.
        const lineStart = src.lastIndexOf("\n", m.index) + 1;
        if (/^\s*(\/\/|\*|\/\*)/.test(src.slice(lineStart, m.index)) || call === "sendEmail()") continue;
        const type = call.match(/meta:\s*\{[^}]*?\btype:\s*["'`]([a-z_]+)["'`]/)?.[1] ?? null;
        calls.push({ where: `${rel}:${src.slice(0, m.index).split("\n").length}`, type });
      }
    }
    // 26 production calls (owner-approved correction 2026-12-04: the earlier
    // "28" also counted two mentions inside config/mailer.js itself).
    expect(calls.length).toBeGreaterThanOrEqual(26);
    const missing = calls.filter((c) => !c.type || !MAIL_TYPES.includes(c.type)).map((c) => c.where);
    expect(missing).toEqual([]);
  });
});

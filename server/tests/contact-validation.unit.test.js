// Pure unit tests for POST /api/contact input validation (no database, no app import).
import { describe, it, expect } from "vitest";
import { validateContactBody, CONTACT_LIMITS } from "../utils/contactValidation.js";
// The real IT Services payload builder lives in the client config (dependency-free module).
import { buildEnquiryPayload as buildItPayload } from "../../client/src/config/itServices.js";
// The real Accounting Services payload builder (client/src/config/accountingServices.js is on main now).
import { buildAcEnquiryPayload, AC_ENQUIRY_SUBJECT } from "../../client/src/config/accountingServices.js";

const shopPayload = (over = {}) => ({
  name: "Ravi Sharma",
  email: "ravi@example.com",
  mobile: "9876543210",
  subject: "General Inquiry",
  message: "Do you deliver to Indirapuram?",
  ...over,
});

const accountingPayload = (details = "Need monthly bookkeeping and Tally entry.") =>
  buildAcEnquiryPayload({
    name: "Meena Gupta", businessName: "Gupta Traders", mobile: "9811223344", email: "meena@example.com",
    businessType: "Retail shop", service: "Tally Prime entry / maintenance", details,
  });

describe("backward compatibility: every existing form payload is still accepted", () => {
  it("shop Contact page payload", () => {
    const r = validateContactBody(shopPayload());
    expect(r.ok).toBe(true);
    expect(r.honeypot).toBe(false);
    expect(r.value).toEqual({ name: "Ravi Sharma", email: "ravi@example.com", mobile: "9876543210", subject: "General Inquiry", message: "Do you deliver to Indirapuram?" });
  });

  it("shop Contact page with the optional mobile left empty", () => {
    const r = validateContactBody(shopPayload({ mobile: "" }));
    expect(r.ok).toBe(true);
    expect(r.value.mobile).toBe("");
  });

  it("shop Contact page with mobile omitted or null", () => {
    for (const mobile of [undefined, null]) {
      const p = shopPayload(); if (mobile === undefined) delete p.mobile; else p.mobile = null;
      const r = validateContactBody(p);
      expect(r.ok, String(mobile)).toBe(true);
      expect(r.value.mobile).toBe("");
    }
  });

  it("IT Services payload built by the real client builder", () => {
    const p = buildItPayload({ name: "Anil Verma", businessName: "Verma Stores", mobile: "9998887776", email: "anil@example.com", service: "Business Website Development", budget: "Under ₹15,000", details: "Need a simple website for my shop." });
    const r = validateContactBody(p);
    expect(r.ok).toBe(true);
    expect(r.value.subject).toBe("IT Services Enquiry");
  });

  it("Accounting Services payload from the REAL client builder, including a maximum-length details field (2000 chars) and Hindi text", () => {
    expect(accountingPayload().subject).toBe(AC_ENQUIRY_SUBJECT);
    expect(validateContactBody(accountingPayload("क".repeat(2000))).ok).toBe(true);
    expect(validateContactBody(accountingPayload("x".repeat(2000))).ok).toBe(true);
  });

  it("IT Services payload with every field at its maximum, including a 24-character phone, keeps its requestId", () => {
    const x = (n) => "x".repeat(n);
    const phone = "+971 (0) 50 - 123 4567 8";
    expect(phone).toHaveLength(24);
    const p = buildItPayload({ name: x(100), businessName: x(100), mobile: phone, country: "Other", otherCountry: x(60), email: "a@example.com", service: x(80), budget: x(60), details: x(2000) }, "5B9F2C1E-8A47-4C3D-9E10-0A1B2C3D4E5F");
    const r = validateContactBody(p);
    expect(r.ok).toBe(true);
    expect(r.value.mobile).toBe(phone);
    expect(r.requestId).toBe("5b9f2c1e-8a47-4c3d-9e10-0a1b2c3d4e5f");
  });

  it("a missing or malformed requestId is ignored, not rejected", () => {
    for (const requestId of [undefined, null, "", "abc", 5, { $ne: "" }, ["a"]]) {
      expect(validateContactBody(shopPayload({ requestId })), JSON.stringify(requestId)).toMatchObject({ ok: true, requestId: null });
    }
  });

  it("existing error messages are unchanged for the cases that were already rejected", () => {
    expect(validateContactBody({ name: "A" })).toMatchObject({ ok: false, status: 400, message: "Name, email, subject and message are required" });
    expect(validateContactBody(shopPayload({ email: "not-an-email" }))).toMatchObject({ ok: false, status: 400, message: "Please enter a valid email address" });
  });

  it("surrounding whitespace is trimmed and the email is lower-cased", () => {
    const r = validateContactBody(shopPayload({ name: "  Ravi  ", email: "  RAVI@Example.COM ", message: "  hello  " }));
    expect(r.value).toMatchObject({ name: "Ravi", email: "ravi@example.com", message: "hello" });
  });

  it("unknown extra fields are ignored and never returned", () => {
    const r = validateContactBody(shopPayload({ isRead: true, role: "admin", _id: "x", createdAt: "2020" }));
    expect(r.ok).toBe(true);
    expect(Object.keys(r.value).sort()).toEqual(["email", "message", "mobile", "name", "subject"]);
  });
});

describe("type validation: nothing but strings gets through", () => {
  const bad = [{ $ne: "" }, { $gt: "" }, ["a"], 123, true, {}, null];
  for (const field of ["name", "email", "subject", "message"]) {
    for (const v of bad) {
      it(`${field} = ${JSON.stringify(v)} is rejected with 400`, () => {
        const r = validateContactBody(shopPayload({ [field]: v }));
        expect(r.ok).toBe(false);
        expect(r.status).toBe(400);
      });
    }
  }
  for (const v of [{ $ne: "" }, ["9"], 9876543210, true]) {
    it(`mobile = ${JSON.stringify(v)} is rejected with 400`, () => {
      expect(validateContactBody(shopPayload({ mobile: v }))).toMatchObject({ ok: false, status: 400 });
    });
  }
  for (const body of [undefined, null, "text", 5, [], [shopPayload()]]) {
    it(`body = ${JSON.stringify(body)} is rejected with 400`, () => {
      expect(validateContactBody(body)).toMatchObject({ ok: false, status: 400 });
    });
  }
  it("whitespace-only required fields are rejected (not stored as blanks)", () => {
    expect(validateContactBody(shopPayload({ name: "   " }))).toMatchObject({ ok: false, status: 400 });
    expect(validateContactBody(shopPayload({ message: "\n\t " }))).toMatchObject({ ok: false, status: 400 });
  });
});

describe("length limits", () => {
  it("limits are the documented ones", () => {
    expect(CONTACT_LIMITS).toEqual({ name: 100, email: 254, mobile: 40, subject: 150, message: 5000 });
  });
  const cases = [
    ["name", "n", 100, (n) => "a".repeat(n)],
    ["subject", "s", 150, (n) => "s".repeat(n)],
    ["message", "m", 5000, (n) => "m".repeat(n)],
    ["mobile", "9", 40, (n) => "9".repeat(n)],
  ];
  for (const [field, , max, make] of cases) {
    it(`${field}: exactly ${max} accepted, ${max + 1} rejected with 400`, () => {
      expect(validateContactBody(shopPayload({ [field]: make(max) })).ok).toBe(true);
      const r = validateContactBody(shopPayload({ [field]: make(max + 1) }));
      expect(r).toMatchObject({ ok: false, status: 400 });
      expect(r.message).toMatch(/too long/i);
    });
  }
  it("email longer than 254 characters is rejected", () => {
    const long = `${"a".repeat(250)}@example.com`;
    expect(validateContactBody(shopPayload({ email: long })).ok).toBe(false);
  });
  it("limits are measured after trimming", () => {
    expect(validateContactBody(shopPayload({ name: `  ${"a".repeat(100)}  ` })).ok).toBe(true);
  });
});

describe("honeypot", () => {
  it("a filled 'website' field is flagged as spam (to be dropped silently) before any other check", () => {
    expect(validateContactBody({ website: "http://spam.example" })).toEqual({ ok: true, honeypot: true });
    expect(validateContactBody(shopPayload({ website: "x" }))).toEqual({ ok: true, honeypot: true });
    expect(validateContactBody(shopPayload({ website: { a: 1 } }))).toEqual({ ok: true, honeypot: true });
  });
  it("an empty or missing 'website' field is a normal request", () => {
    expect(validateContactBody(shopPayload({ website: "" })).honeypot).toBe(false);
    expect(validateContactBody(shopPayload()).honeypot).toBe(false);
  });
});

// The mailer splits a recipient on "," and ";" (admin lists need that), so a customer address must be exactly one.
describe("email: exactly one address", () => {
  const rejected = {
    comma: "a@example.com,b@example.org",
    "comma and space": "a@example.com, b@example.org",
    semicolon: "a@example.com;b@example.org",
    "separator before one address": "a,b@example.com",
    "separator after one address": "a@example.com,",
    "two @ signs": "a@b@example.com",
    "display name form": "Ravi<ravi@example.com>",
    "quoted local part": '"a"@example.com',
    "colon": "mailto:a@example.com",
    "NUL inside": "a\u0000b@example.com",
    "newline inside": "a@example.com\nbcc:b@example.org",
    "invisible direction mark": "a\u202eb@example.com",
    "a full-length list": Array.from({ length: 30 }, (_, i) => `${i}@a.io`).join(","),
  };
  for (const [label, email] of Object.entries(rejected)) {
    it(`${label} is rejected`, () => {
      expect(validateContactBody(shopPayload({ email }))).toEqual({ ok: false, status: 400, message: "Please enter a valid email address" });
    });
  }
  it("ordinary single addresses are still accepted", () => {
    for (const email of ["ravi@example.com", "ravi.sharma+shop@mail.example.co.in", "o'brien@example.com", "a_b-c@ex-ample.com", "रवि@example.com"]) {
      expect(validateContactBody(shopPayload({ email })), email).toMatchObject({ ok: true, value: { email } });
    }
  });
});

describe("name and subject: one clean line", () => {
  for (const field of ["name", "subject"]) {
    const clean = (v) => validateContactBody(shopPayload({ [field]: v }));
    it(`${field}: line breaks and control characters become one space`, () => {
      expect(clean("Ravi\r\nBcc: x@example.org").value[field]).toBe("Ravi Bcc: x@example.org");
      expect(clean("A\u0000\u0007\tB\u007fC\u0085D\u2028E\u2029F").value[field]).toBe("A B C D E F");
    });
    it(`${field}: characters that reverse the text direction are removed`, () => {
      expect(clean("Ravi\u202egnp.exe\u2066x\u2069").value[field]).toBe("Ravi gnp.exe x");
    });
    it(`${field}: only control characters counts as blank`, () => {
      expect(clean("\u0000\u202e\u0007")).toMatchObject({ ok: false, status: 400, message: "Name, email, subject and message are required" });
    });
    it(`${field}: Hindi and English text is unchanged`, () => {
      // \u200d and \u200c are invisible but change how Hindi letters join, so they must stay.
      for (const v of ["दीपक मित्तल", "क्\u200dष", "क्\u200cष", "José O'Brien-Smith", "Meena  Gupta (Delhi) & Co.", "Ravi 🙂"]) expect(clean(v).value[field]).toBe(v);
    });
    it(`${field}: length is measured after cleaning`, () => {
      const max = CONTACT_LIMITS[field];
      expect(clean(`${"a".repeat(max)}\u0000\u0000`).ok).toBe(true);
      expect(clean(`${"a".repeat(max)}\u0000b`).ok).toBe(false);
    });
  }
  it("the message keeps its line breaks", () => {
    expect(validateContactBody(shopPayload({ message: "line 1\nline 2" })).value.message).toBe("line 1\nline 2");
  });
});

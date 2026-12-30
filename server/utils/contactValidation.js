import { isValidRequestId } from "./businessEnquiryConfig.js";

// Input validation for the public POST /api/contact endpoint.
//
// That endpoint is shared by three forms (shop Contact page, IT Services, Accounting Services), so the
// rules below are deliberately the loosest that still close the gaps found in the 2026-12-18 review:
//  - only plain strings get through (an object like { "$ne": "" } or an array used to reach Mongoose and
//    fail as a 500 "Cast to string" error),
//  - every field has a maximum length (the client-side maxLength can be bypassed by calling the API),
//  - a filled honeypot field is treated as spam,
//  - surrounding whitespace is trimmed and blank required fields are rejected,
//  - the email is exactly one address, and name and subject are one line without control characters.
// Messages for the cases that were already rejected before are unchanged.

// mobile: the IT form allows 24 characters (country code, spaces, brackets); the shop form has no limit and a
// visitor may type two numbers, so the server only stops clearly oversized values.
export const CONTACT_LIMITS = Object.freeze({
  name: 100,
  email: 254,
  mobile: 40,
  subject: 150,
  message: 5000,
});

const REQUIRED_MESSAGE = "Name, email, subject and message are required";
const EMAIL_MESSAGE = "Please enter a valid email address";
const INVALID_MESSAGE = "Invalid request";

const LABELS = { name: "Name", email: "Email", mobile: "Mobile number", subject: "Subject", message: "Message" };

// The mailer splits a recipient on "," and ";" (the admin lists need that), so an address containing one would
// send the customer's confirmation to several people. The other characters are only valid in quoted or
// "Name <address>" forms, which the form does not need. \p{Cc} and \p{Cf}: control and invisible characters.
const NOT_IN_ONE_ADDRESS = /[\s,;:<>()[\]\\"\p{Cc}\p{Cf}]/u;

// Control characters, line breaks and text-direction characters. The invisible joiners U+200C and U+200D are
// deliberately not here: Hindi text needs them.
const UNSAFE_IN_LINE = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]+/gu;
const cleanLine = (text) => text.replace(UNSAFE_IN_LINE, " ").trim();

// Was a single regex with 3 quantified groups over overlapping character classes -- CodeQL flagged that
// as polynomial-backtracking-prone on adversarial input. Splitting on the only "@" with plain string
// operations does the same structural check with no backtracking possible.
export const isValidEmail = (email) => {
  if (!email || typeof email !== "string" || email.length > CONTACT_LIMITS.email) return false;
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) return false;
  if (email.indexOf("@") !== atIndex || NOT_IN_ONE_ADDRESS.test(email)) return false;
  const domainPart = email.slice(atIndex + 1);
  if (!domainPart.includes(".")) return false;
  if (domainPart.startsWith(".") || domainPart.endsWith(".")) return false;
  return true;
};

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const bad = (message) => ({ ok: false, status: 400, message });

/**
 * @returns {{ok:false,status:400,message:string}
 *         | {ok:true,honeypot:true}
 *         | {ok:true,honeypot:false,requestId:string|null,
 *            value:{name:string,email:string,mobile:string,subject:string,message:string}}}
 */
export const validateContactBody = (body) => {
  if (!isPlainObject(body)) return bad(INVALID_MESSAGE);

  // Honeypot: real visitors never see this field, bots fill it. Checked first so a bot gets the same
  // success answer whatever else it sent.
  if (body.website) return { ok: true, honeypot: true };

  const { name, email, mobile, subject, message } = body;

  // Required fields must be present (as before); anything that is not a string is invalid, not "missing".
  const required = [name, email, subject, message];
  if (required.some((v) => v === undefined || v === null)) return bad(REQUIRED_MESSAGE);
  if (required.some((v) => typeof v !== "string")) return bad(INVALID_MESSAGE);
  if (mobile !== undefined && mobile !== null && typeof mobile !== "string") return bad(INVALID_MESSAGE);

  const value = {
    name: cleanLine(name),
    email: email.trim().toLowerCase(),
    mobile: typeof mobile === "string" ? mobile.trim() : "",
    subject: cleanLine(subject),
    message: message.trim(),
  };

  if (!value.name || !value.email || !value.subject || !value.message) return bad(REQUIRED_MESSAGE);

  for (const field of ["name", "mobile", "subject", "message"]) {
    if (value[field].length > CONTACT_LIMITS[field]) return bad(`${LABELS[field]} is too long`);
  }
  if (value.email.length > CONTACT_LIMITS.email) return bad(`${LABELS.email} is too long`);
  if (!isValidEmail(value.email)) return bad(EMAIL_MESSAGE);

  // Optional id for duplicate protection. As before, a malformed one is ignored: the enquiry still counts.
  const requestId = isValidRequestId(body.requestId) ? body.requestId.toLowerCase() : null;

  return { ok: true, honeypot: false, requestId, value };
};

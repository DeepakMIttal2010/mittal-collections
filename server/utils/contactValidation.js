// Input validation for the public POST /api/contact endpoint.
//
// That endpoint is shared by three forms (shop Contact page, IT Services, Accounting Services), so the
// rules below are deliberately the loosest that still close the gaps found in the 2026-12-18 review:
//  - only plain strings get through (an object like { "$ne": "" } or an array used to reach Mongoose and
//    fail as a 500 "Cast to string" error),
//  - every field has a maximum length (the client-side maxLength can be bypassed by calling the API),
//  - a filled honeypot field is treated as spam,
//  - surrounding whitespace is trimmed and blank required fields are rejected.
// Messages for the cases that were already rejected before are unchanged.

export const CONTACT_LIMITS = Object.freeze({
  name: 100,
  email: 254,
  mobile: 20,
  subject: 150,
  message: 5000,
});

const REQUIRED_MESSAGE = "Name, email, subject and message are required";
const EMAIL_MESSAGE = "Please enter a valid email address";
const INVALID_MESSAGE = "Invalid request";

const LABELS = { name: "Name", email: "Email", mobile: "Mobile number", subject: "Subject", message: "Message" };

// Was a single regex with 3 quantified groups over overlapping character classes -- CodeQL flagged that
// as polynomial-backtracking-prone on adversarial input. Splitting on the LAST "@" with plain string
// operations does the same structural check with no backtracking possible.
export const isValidEmail = (email) => {
  if (!email || typeof email !== "string" || email.length > CONTACT_LIMITS.email) return false;
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) return false;
  const localPart = email.slice(0, atIndex);
  const domainPart = email.slice(atIndex + 1);
  if (/\s/.test(localPart) || /\s/.test(domainPart)) return false;
  if (!domainPart.includes(".")) return false;
  if (domainPart.startsWith(".") || domainPart.endsWith(".")) return false;
  return true;
};

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const bad = (message) => ({ ok: false, status: 400, message });

/**
 * @returns {{ok:false,status:400,message:string}
 *         | {ok:true,honeypot:true}
 *         | {ok:true,honeypot:false,value:{name:string,email:string,mobile:string,subject:string,message:string}}}
 */
export const validateContactBody = (body) => {
  if (!isPlainObject(body)) return bad(INVALID_MESSAGE);

  // Honeypot: real visitors never see this field, bots fill it. Checked first so a bot gets the same
  // success answer whatever else it sent.
  if (body.website) return { ok: true, honeypot: true };

  const { name, email, mobile, subject, message } = body;

  // Required fields must be present (as before); anything that is not a string is invalid, not "missing".
  if (name === undefined || email === undefined || subject === undefined || message === undefined) {
    return bad(REQUIRED_MESSAGE);
  }
  for (const v of [name, email, subject, message]) {
    if (typeof v !== "string") return bad(INVALID_MESSAGE);
  }
  if (mobile !== undefined && mobile !== null && typeof mobile !== "string") return bad(INVALID_MESSAGE);

  const value = {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    mobile: typeof mobile === "string" ? mobile.trim() : "",
    subject: subject.trim(),
    message: message.trim(),
  };

  if (!value.name || !value.email || !value.subject || !value.message) return bad(REQUIRED_MESSAGE);

  for (const field of ["name", "mobile", "subject", "message"]) {
    if (value[field].length > CONTACT_LIMITS[field]) return bad(`${LABELS[field]} is too long`);
  }
  if (value.email.length > CONTACT_LIMITS.email) return bad(`${LABELS.email} is too long`);
  if (!isValidEmail(value.email)) return bad(EMAIL_MESSAGE);

  return { ok: true, honeypot: false, value };
};

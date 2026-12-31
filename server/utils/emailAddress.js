// The one check for an email address typed into a public form: registration, contact, IT and Accounting enquiries,
// newsletter, back-in-stock alert, business enquiry and customer review.

export const EMAIL_MAX_LENGTH = 254;

// The mailer splits a recipient on "," and ";" (the admin lists need that), so an address containing one would
// send a customer email to several people. The other characters are only valid in quoted or
// "Name <address>" forms, which these forms do not need. \p{Cc} and \p{Cf}: control and invisible characters.
const NOT_IN_ONE_ADDRESS = /[\s,;:<>()[\]\\"\p{Cc}\p{Cf}]/u;

// Was a single regex with 3 quantified groups over overlapping character classes -- CodeQL flagged that
// as polynomial-backtracking-prone on adversarial input. Splitting on the only "@" with plain string
// operations does the same structural check with no backtracking possible.
export const isValidEmail = (email) => {
  if (!email || typeof email !== "string" || email.length > EMAIL_MAX_LENGTH) return false;
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) return false;
  if (email.indexOf("@") !== atIndex || NOT_IN_ONE_ADDRESS.test(email)) return false;
  const domainPart = email.slice(atIndex + 1);
  if (!domainPart.includes(".")) return false;
  if (domainPart.startsWith(".") || domainPart.endsWith(".")) return false;
  return true;
};

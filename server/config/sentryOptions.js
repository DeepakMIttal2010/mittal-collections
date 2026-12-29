// What the server may send to Sentry when something fails. Kept apart from instrument.js so that it can be
// tested on its own.
//
// By default Sentry v11 also sends the request body, the visitor's IP address and the query string, and it adds
// recent console output to every error. On this server those hold names, phone numbers, emails, addresses and
// free text. Only the error, its stack trace, the route and a few harmless headers are needed to fix a bug.

const HEADERS_KEPT = Object.freeze(["host", "origin", "user-agent", "accept", "content-type", "content-length"]);

export const sentryDataCollection = Object.freeze({
  httpBodies: [],
  userInfo: false, // the SDK would otherwise set user.ip_address
  cookies: false,
  urlQueryParams: false,
  httpHeaders: Object.freeze({ request: Object.freeze({ allow: HEADERS_KEPT }), response: false }),
  databaseQueryData: false,
  stackFrameVariables: false,
});

// Console: every console line before an error is attached to it, and several of ours name a customer's email.
// Those lines are still in the hosting logs.
// LocalVariablesAsync: attaches Node's inspector/debugger protocol to capture local variables in stack traces —
// confirmed to add ~4.3s to this app's own startup (mongoose alone went from ~330ms to ~4.6s once it was active).
const INTEGRATIONS_OFF = ["Console", "LocalVariablesAsync"];
export const sentryIntegrations = (defaults) => defaults.filter(({ name }) => !INTEGRATIONS_OFF.includes(name));

const EMAIL = /[^\s@"'`<>(){}[\],;:=/?&]{1,64}(?:@|%40)[^\s@"'`<>(){}[\],;:=/?&]{1,255}/gi;
// Ten or more digits, also when written as +91 98765-43210: phone, bank account and card numbers.
const LONG_NUMBER = /(?<![\w.])\+?\d(?:[ -]?\d){9,}(?!\w)/g;
const PAN_OR_GSTIN = /\b(?:\d{2})?[a-z]{5}\d{4}[a-z](?:[a-z\d]{3})?\b/gi;
const MAX_TEXT = 2000;

// JSON.parse errors quote a piece of the text they were given.
const dropJsonSnippet = (text) => {
  const start = text.indexOf('"');
  const end = text.lastIndexOf(" is not valid JSON");
  return start === -1 || end < start ? text : `${text.slice(0, start)}[removed]${text.slice(end)}`;
};

export const redactText = (text) =>
  typeof text !== "string"
    ? text
    : dropJsonSnippet(text.slice(0, MAX_TEXT))
        .replace(EMAIL, "[email]")
        .replace(PAN_OR_GSTIN, "[tax id]")
        .replace(LONG_NUMBER, "[number]");

// Database errors quote the stored or submitted value ("Cast to Number failed for value ...", "dup key: { ... }").
// A name cannot be recognised by a pattern, so their text is rebuilt from the field names and error codes.
const DATA_ERRORS = ["ValidationError", "ValidatorError", "CastError", "StrictModeError", "ObjectExpectedError",
  "ObjectParameterError", "MongoServerError", "MongoBulkWriteError", "MongoWriteConcernError", "BSONError"];

const describeDataError = (error) => {
  if (!error) return "[details removed]";
  if (error.errors && typeof error.errors === "object") {
    const fields = Object.entries(error.errors).map(([field, e]) => `${redactText(field)} (${e?.kind || e?.name || "invalid"})`);
    return `Invalid fields: ${fields.join(", ")}`;
  }
  const facts = [
    error.path && `field ${redactText(String(error.path))}`,
    error.kind && `kind ${error.kind}`,
    error.code && `code ${error.code}`,
    error.codeName,
    error.keyPattern && `index ${Object.keys(error.keyPattern).join(", ")}`,
  ].filter(Boolean);
  return facts.length ? `${facts.join("; ")} [details removed]` : "[details removed]";
};

// The reported error and everything it was caused by.
const errorChain = (error) => {
  const chain = [];
  for (let e = error; e && typeof e === "object" && !chain.includes(e) && chain.length < 10; e = e.cause) chain.push(e);
  return chain;
};

// Runs on every error event just before it leaves the process. If this ever throws, Sentry drops the event.
export const scrubSentryEvent = (event, hint) => {
  const chain = errorChain(hint?.originalException);
  for (const ex of event.exception?.values ?? []) {
    ex.value = DATA_ERRORS.includes(ex.type)
      ? describeDataError(chain.find((e) => e.name === ex.type && e.message === ex.value))
      : redactText(ex.value);
  }

  event.message = redactText(event.message);
  if (event.logentry) event.logentry = { message: redactText(event.logentry.message) };
  event.transaction = redactText(event.transaction);

  // The raw contents of a rejected non-Error object end up here; the server never sets `extra` itself.
  delete event.extra;
  delete event.user;

  if (event.request) {
    const { method, url, headers = {} } = event.request;
    event.request = {
      method,
      url: redactText(url?.split(/[?#]/)[0]),
      headers: Object.fromEntries(Object.entries(headers).filter(([name]) => HEADERS_KEPT.includes(name.toLowerCase()))),
    };
  }
  return event;
};

// Breadcrumbs are the calls made before the error. For an outgoing call only the site is kept: the path and
// query can hold a PIN code or other customer input.
export const scrubSentryBreadcrumb = (crumb) => {
  if (crumb.category === "console") return null;
  const clean = { ...crumb, message: redactText(crumb.message) };
  if (crumb.data) {
    const { url, "http.method": method, method: verb, status_code: status } = crumb.data;
    clean.data = { url: URL.canParse(url) ? new URL(url).origin : undefined, method: verb ?? method, status_code: status };
  }
  return clean;
};

// What the browser may send to Sentry when a page fails. Same rules as server/config/sentryOptions.js, for the
// places where a browser can expose personal data: the page address, recent actions and error text.

export const sentryDataCollection = Object.freeze({
  userInfo: false, // also tells Sentry not to record the visitor's IP address
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent"] }, response: false }, // which browser it was
  httpBodies: [],
  urlQueryParams: false,
  stackFrameVariables: false,
});

const MAX_TEXT = 2000;
const EMAIL = /[^\s@"'`<>(){}[\],;:=/?&]{1,64}(?:@|%40)[^\s@"'`<>(){}[\],;:=/?&]{1,255}/gi;
// Ten or more digits, also when written as +91 98765-43210: phone, bank account and card numbers.
const LONG_NUMBER = /(?<![\w.])\+?\d(?:[ -]?\d){9,}(?!\w)/g;
const PAN_OR_GSTIN = /\b(?:\d{2})?[a-z]{5}\d{4}[a-z](?:[a-z\d]{3})?\b/gi;
const URL_IN_TEXT = /(?:https?:\/\/|\/)[^\s"'`<>()]+/g;

// The part of an address after these words is private: a password-reset token, a customer's PIN code.
const PRIVATE_AFTER = /\/(reset-password|check-pincode)\/[^/?#]+/gi;
// A sign-in or unsubscribe key elsewhere in a path. Product names are long too, but are words joined by hyphens.
const isLongToken = (part) => part.length >= 32 && !/\.(?:m?js|css)$/.test(part) && /(?=\D*\d)\w{20}/.test(part);

// Drops the query string and #fragment, and private parts of the path. Record ids and page names stay.
export const cleanUrl = (url) =>
  typeof url !== "string"
    ? undefined
    : url
        .slice(0, MAX_TEXT)
        .split(/[?#]/)[0]
        .replace(PRIVATE_AFTER, "/$1/[removed]")
        .split("/").map((part) => (isLongToken(part) ? "[removed]" : part)).join("/")
        .replace(EMAIL, "[email]");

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
        .replace(URL_IN_TEXT, cleanUrl)
        .replace(EMAIL, "[email]")
        .replace(PAN_OR_GSTIN, "[tax id]")
        .replace(LONG_NUMBER, "[number]");

// Runs on every error event just before it is sent. If this ever throws, Sentry drops the event.
export const scrubSentryEvent = (event) => {
  for (const ex of event.exception?.values ?? []) {
    ex.value = redactText(ex.value);
    for (const frame of ex.stacktrace?.frames ?? []) {
      // An error raised by code inside the page itself carries the page address as its file name.
      if (frame.filename) frame.filename = cleanUrl(frame.filename);
      if (frame.abs_path) frame.abs_path = cleanUrl(frame.abs_path);
    }
  }
  event.message = redactText(event.message);
  if (event.logentry) event.logentry = { message: redactText(event.logentry.message) };
  event.transaction = cleanUrl(event.transaction);
  delete event.user;

  // ErrorBoundary adds the names of the React components; anything else here could be a raw object.
  const componentStack = event.extra?.componentStack;
  event.extra = componentStack ? { componentStack: redactText(componentStack) } : undefined;

  if (event.request) {
    const userAgent = event.request.headers?.["User-Agent"];
    event.request = { url: cleanUrl(event.request.url), headers: userAgent ? { "User-Agent": userAgent } : {} };
  }
  return event;
};

// Breadcrumbs are the visitor's last actions before the error: pages opened, buttons clicked, calls made.
export const scrubSentryBreadcrumb = (crumb) => {
  // Console lines can hold whole objects, such as a form or an order.
  if (crumb.category === "console") return null;
  const { url, from, to, method, status_code: status } = crumb.data ?? {};
  // Labels can name a person ("Edit address of ..."); the element type, id, class and name are enough.
  const message = redactText(crumb.message?.replace(/\[(?:aria-label|title|alt)="[^"]*"\]/g, ""));
  const data = { url: cleanUrl(url), from: cleanUrl(from), to: cleanUrl(to), method, status_code: status };
  return { ...crumb, message, data: Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) };
};

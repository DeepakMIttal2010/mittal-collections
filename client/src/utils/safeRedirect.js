// Where a customer may be sent after logging in or signing up (checkout login PR-1, 2026-12-14).
//
// The ?redirect= value comes from the URL, so it is untrusted. Only the customer pages the app
// itself sends people to login from are allowed (ProtectedRoute's 15 routes + the product page's
// "log in to review / ask" links), plus "/". Everything else, including other sites, admin pages
// and anything malformed, goes to "/". Admin pages are not here on purpose: they have their own
// /admin/login.
//
// The value is parsed with the URL parser against a fixed base (not "does it start with /"), so
// "//evil.com", "/\evil.com", "https://..." and encoded variants all become another origin and are
// refused. The query is kept (e.g. /addresses/add?redirect=/checkout); the hash is dropped.
//
//   safeRedirect(raw, fallback = "/")
//     raw missing ("" / null / undefined) -> fallback
//     raw valid                           -> the same-site path + query
//     raw invalid                         -> "/"

const BASE = "https://mittalcollections.invalid";
const MAX_LENGTH = 300;
const ID = "[A-Za-z0-9_-]{1,64}";
const SLUG = "[A-Za-z0-9_-]{1,200}";

const ALLOWED_PATHS = [
  "/",
  "/checkout",
  "/account",
  "/change-password",
  "/edit-profile",
  "/loyalty-history",
  "/addresses",
  "/addresses/add",
  "/addresses/edit/:id",
  "/my-orders",
  "/my-orders/:id",
  "/my-orders/:id/receipt",
  "/tickets",
  "/tickets/:id",
  "/returns",
  "/notifications",
  "/product/:id",
  "/product/:id/:slug",
];

const ALLOWED_PATTERNS = ALLOWED_PATHS.map(
  (path) => new RegExp(`^${path.replace(":id", ID).replace(":slug", SLUG)}$`),
);

// Browsers silently drop tabs/newlines from URLs and read "\" as "/", so a value that only becomes
// valid after that clean-up is refused outright instead of being "repaired" by the URL parser.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const hasMalformedEncoding = (value) => {
  try {
    decodeURIComponent(value); // decoded once, only to detect broken "%" sequences; never used
    return false;
  } catch {
    return true;
  }
};

export function safeRedirect(raw, fallback = "/") {
  if (raw === undefined || raw === null || raw === "") return fallback;
  if (typeof raw !== "string" || raw.length > MAX_LENGTH || !raw.startsWith("/")) return "/";
  if (CONTROL_CHARS.test(raw) || raw.includes("\\") || hasMalformedEncoding(raw)) return "/";

  let url;
  try {
    url = new URL(raw, BASE);
  } catch {
    return "/";
  }

  if (url.origin !== BASE) return "/";
  if (!ALLOWED_PATTERNS.some((pattern) => pattern.test(url.pathname))) return "/";

  return `${url.pathname}${url.search}`;
}

// True when a redirect already cleaned by safeRedirect() is the checkout
// page: exactly "/checkout", with or without a query string. Used to show
// the "log in to place your order" notice and the "Back to cart" link on
// /login and /register (S1b, 2026-12-16). Give it ONLY safeRedirect()'s
// result, never the raw ?redirect= value. Look-alikes such as
// "/checkout-other", "/checkoutevil" or "/checkout/" are not checkout.
export const isCheckoutRedirect = (value) =>
  typeof value === "string" && /^\/checkout(?:\?|$)/.test(value);

import { rewrite, next } from "@vercel/edge";

// Handles exactly the one gap client/api/render.js's own comment already
// documents: vercel.json's rewrite rules correctly send a bot to
// /api/render for /product/*, /category/*, /articles/* (there's no static
// file at those paths to compete with), but Vercel serves the static
// index.html straight from disk for an exact "/" request — that takes
// precedence over vercel.json's `rewrites` regardless of the bot
// user-agent `has` condition, so a bare-domain WhatsApp/Facebook share
// always saw the generic shell instead of buildMeta()'s already-written
// homepage branch in render.js. Edge Middleware runs earlier in the
// request pipeline than that static-file lookup, so it's the one place
// that can actually intercept "/" before Vercel serves the file — this
// file's only job is routing that one case to the endpoint that already
// knows how to handle it.
//
// Keep this regex identical to the `has` user-agent pattern in
// vercel.json's product/category/article rewrites — they exist to
// recognise the same set of bots, just via two different Vercel
// mechanisms (a rewrite `has` condition can't match on an exact-file
// path like "/", which is exactly why this middleware exists instead).
const BOT_USER_AGENT =
  /([bB]ot|Google|facebookexternalhit|WhatsApp|Pinterest|embedly|Quora Link Preview|Slurp|ia_archiver|Discordbot|TelegramBot|redirectionio|[Cc]hat[Gg][Pp][Tt]-[Uu]ser|[Pp]erplexity-[Uu]ser|[Cc]laude-[Uu]ser|[Mm]eta-[Ee]xternal[Aa]gent|Bytespider|[Aa]nthropic-[Aa][Ii]|[Cc]ohere-[Aa][Ii]|Baiduspider)/;

// The canonical frontend host — every <link rel="canonical">, sitemap
// entry and JSON-LD @id across the site already uses SITE_URL
// (https://www.mittalcollections.com), so this is the only host that
// should ever serve a 200. Every Vercel project also gets a permanent
// *.vercel.app domain that serves the exact same site alongside this,
// with no redirect of its own — a visitor who lands there (an old shared
// link, a search engine that indexed it, anyone typing it directly) gets
// a fully broken page: every API fetch fails "Not allowed by CORS" since
// that domain was never in the allowlist (confirmed live via a real
// Sentry production error, 12 events over 12 days, 2026-09-16). The bare
// apex (mittalcollections.com, no www) has the same problem for SEO
// specifically even though CORS allows it (server/app.js's
// ALLOWED_ORIGINS lists it too, for any lingering direct API callers) —
// left un-redirected, it's a second fully crawlable host serving
// identical content, splitting crawl budget/link signal instead of
// being a hard 301 onto the one canonical URL every page already claims.
// Redirect any host that isn't the canonical one, apex included, rather
// than trying to special-case every domain Vercel might ever hand out.
const CANONICAL_HOST = "www.mittalcollections.com";

// ---------------------------------------------------------------------------
// CS Geetika Mittal profile site (/cs-geetika-mittal*).
//
// It is a separate person's site that is only HOSTED on this domain, so its HTML shell must
// not carry the shop's identity (icons, install manifest, iOS title, fonts). Browsers get
// dist/cs-geetika.html (built by scripts/build-cs-html.mjs from index.html); bots keep going to
// /api/render through vercel.json's rewrites, which uses the same shell. Unknown URLs under the
// prefix get a genuine HTTP 404 (with the CS shell, so the CS-branded not-found page renders).
//
// KILL SWITCH: set CS_SHELL_ENABLED to false and redeploy to bypass all of this; CS pages then
// behave exactly as before this change (plain SPA shell, no real 404 for browsers).
// client/api/render.js has its own copy of the flag; scripts/cs-shell-middleware.test.mjs fails
// if the two differ. CS_PAGES must match CS_KNOWN_PATHS in src/cs-geetika/content.js (also tested).
// ---------------------------------------------------------------------------
export const CS_SHELL_ENABLED = true;
export const CS_BASE = "/cs-geetika-mittal";
export const CS_SHELL_PATH = "/cs-geetika.html";
export const CS_PAGES = [
  "/cs-geetika-mittal",
  "/cs-geetika-mittal/contact",
  "/cs-geetika-mittal/disclaimer",
  "/cs-geetika-mittal/links",
];
// Practice services are off, so this URL is a permanent redirect to the CS home page.
export const CS_REDIRECTS = { "/cs-geetika-mittal/services": "/cs-geetika-mittal" };

// React Router decodes the path before matching, so "/cs-geetika%2Dmittal" shows the CS page too and
// must get the CS shell. A malformed escape is left as it is.
const decodePath = (pathname) => {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
};

// "/cs-geetika-mittal" or "/cs-geetika-mittal/..." only. "/cs-geetika/..." (the CS assets) and
// look-alikes such as "/cs-geetika-mittalx" are NOT in the CS page space.
export function isCsPath(pathname) {
  const p = decodePath(pathname).toLowerCase();
  return p === CS_BASE || p.startsWith(`${CS_BASE}/`);
}

const normaliseCsPath = (pathname) => decodePath(pathname).toLowerCase().replace(/\/+$/, "") || "/";

async function handleCsPath(request, url, isBot) {
  // Bots: untouched here; vercel.json's bot-gated rewrites send them to /api/render.
  if (isBot) return next();

  const p = normaliseCsPath(url.pathname);
  if (CS_REDIRECTS[p]) return Response.redirect(new URL(CS_REDIRECTS[p], url), 301);
  if (CS_PAGES.includes(p)) return rewrite(new URL(CS_SHELL_PATH, request.url));

  // Unknown CS URL: a real 404 that still renders the CS-branded not-found page.
  try {
    const shell = await fetch(new URL(CS_SHELL_PATH, request.url));
    if (shell.ok) {
      return new Response(await shell.text(), {
        status: 404,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=0, must-revalidate",
          vary: "User-Agent",
        },
      });
    }
  } catch {
    // fall through
  }
  // The shell could not be read: serve it normally (200) rather than fail the request.
  return rewrite(new URL(CS_SHELL_PATH, request.url));
}

export const config = {
  matcher: "/:path*",
};

export default function middleware(request) {
  return handleRequest(request, CS_SHELL_ENABLED);
}

// Exported (with the flag as a parameter) so the tests can exercise the kill switch.
export async function handleRequest(request, csShellEnabled) {
  const url = new URL(request.url);

  if (
    url.hostname !== CANONICAL_HOST &&
    !url.hostname.startsWith("localhost")
  ) {
    url.hostname = CANONICAL_HOST;
    url.protocol = "https:";
    url.port = "";
    return Response.redirect(url, 301);
  }

  const userAgent = request.headers.get("user-agent") || "";

  if (csShellEnabled && isCsPath(url.pathname)) {
    return handleCsPath(request, url, BOT_USER_AGENT.test(userAgent));
  }

  if (url.pathname === "/") {
    if (BOT_USER_AGENT.test(userAgent)) {
      return rewrite(new URL("/api/render?path=/", request.url));
    }

    // Same "Vercel serves the static file straight from disk, bypassing
    // vercel.json's `rewrites` entirely for an exact '/' request" gap the
    // bot case above exists to work around -- real visitors need the
    // identical interception to reach home.html (see
    // scripts/build-home-html.mjs) instead of the plain index.html.
    return rewrite(new URL("/home.html", request.url));
  }

  return next();
}

// Routing for the CS Geetika Mittal profile site: client/middleware.js decides, per request, whether a
// /cs-geetika-mittal* URL gets the CS shell (200), a real 404 (unknown URL), a 301 (/services), or is left
// alone (bots, shop pages, CS assets). Also covers the kill switch and drift between the hand-kept copies.
//   node --test scripts/cs-shell-middleware.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import middleware, {
  handleRequest, isCsPath, CS_BASE, CS_PAGES, CS_REDIRECTS, CS_SHELL_PATH, CS_SHELL_ENABLED,
} from "../middleware.js";
import { buildCsShell } from "./build-cs-html.mjs";
import { BASE_PATH, CS_KNOWN_PATHS, PRACTICE_SERVICES_ENABLED } from "../src/cs-geetika/content.js";
import renderHandler, { shellPathFor } from "../api/render.js";

test("a percent-encoded CS URL is a CS URL (React Router decodes it, so it would show the CS page in the shop's shell)", () => {
  for (const p of ["/cs-geetika%2Dmittal", "/%63s-geetika-mittal/contact", "/CS-Geetika%2dMittal"]) assert.equal(isCsPath(p), true, p);
  for (const p of ["/cs-geetika%2Dmittalx", "/product/100%", "/%E0%A4%A", "/category/%62edsheets"]) assert.equal(isCsPath(p), false, p);
});

test("percent-encoded CS URLs get the CS shell in browsers, unknown ones a 404", async () => {
  const get = (p) => handleRequest(new Request(`https://www.mittalcollections.com${p}`, { headers: { "user-agent": "Mozilla/5.0 Chrome/140" } }), true);
  assert.equal(new URL((await get("/cs-geetika%2Dmittal/contact")).headers.get("x-middleware-rewrite")).pathname, CS_SHELL_PATH);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<html></html>", { status: 200 });
  try {
    assert.equal((await get("/cs-geetika%2Dmittal/nope")).status, 404);
  } finally {
    globalThis.fetch = realFetch;
  }
});

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const HOST = "https://www.mittalcollections.com";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0 Safari/537.36";
const WHATSAPP = "WhatsApp/2.23.20.0";
const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const CS_SHELL = buildCsShell(read("index.html"));

const req = (path, ua = BROWSER, host = HOST) => new Request(`${host}${path}`, { headers: { "user-agent": ua } });
const kind = (res) =>
  res.headers.get("x-middleware-rewrite") ? `rewrite:${new URL(res.headers.get("x-middleware-rewrite")).pathname}${new URL(res.headers.get("x-middleware-rewrite")).search}`
  : res.headers.get("x-middleware-next") ? "next"
  : `response:${res.status}`;

let shellFetches = [];
let shellMode = "ok"; // "ok" | "fail" | "throw"
const realFetch = globalThis.fetch;
globalThis.fetch = async (u) => {
  shellFetches.push(new URL(String(u)).pathname);
  if (shellMode === "throw") throw new Error("network");
  if (shellMode === "fail") return new Response("not found", { status: 404 });
  return new Response(CS_SHELL, { status: 200, headers: { "content-type": "text/html" } });
};
test.after(() => { globalThis.fetch = realFetch; });

test("CS pages: browsers get the CS shell, whatever the case or trailing slash", async () => {
  for (const path of ["/cs-geetika-mittal", "/cs-geetika-mittal/", "/cs-geetika-mittal/contact", "/cs-geetika-mittal/contact/", "/CS-Geetika-Mittal/Contact"]) {
    assert.equal(kind(await middleware(req(path))), `rewrite:${CS_SHELL_PATH}`, path);
  }
});

test("bots are left alone on CS paths (vercel.json rewrites send them to /api/render)", async () => {
  for (const ua of [WHATSAPP, GOOGLEBOT]) {
    for (const path of ["/cs-geetika-mittal", "/cs-geetika-mittal/contact", "/cs-geetika-mittal/nope", "/cs-geetika-mittal/services"]) {
      assert.equal(kind(await middleware(req(path, ua))), "next", `${ua} ${path}`);
    }
  }
});

test("unknown CS URLs are a genuine 404 that still renders the CS shell (direct open and refresh alike)", async () => {
  for (const path of ["/cs-geetika-mittal/xyz", "/cs-geetika-mittal/privacy", "/cs-geetika-mittal/a/b", "/cs-geetika-mittal/contact/extra"]) {
    for (let load = 1; load <= 2; load++) { // second iteration = browser refresh
      shellFetches = [];
      const res = await middleware(req(path));
      assert.equal(res.status, 404, `${path} (load ${load})`);
      assert.match(res.headers.get("content-type"), /text\/html/);
      assert.equal(res.headers.get("vary"), "User-Agent");
      assert.deepEqual(shellFetches, [CS_SHELL_PATH]);
      const body = await res.text();
      assert.equal(body, CS_SHELL, "body is the CS shell");
      assert.ok(body.includes('/cs-geetika/manifest.json') && !/mittal\s+collections/i.test(body));
    }
  }
});

test("if the CS shell cannot be read, an unknown URL falls back to the normal CS shell (200), never an error", async () => {
  for (const mode of ["fail", "throw"]) {
    shellMode = mode;
    assert.equal(kind(await middleware(req("/cs-geetika-mittal/xyz"))), `rewrite:${CS_SHELL_PATH}`, mode);
  }
  shellMode = "ok";
});

test("/services is a permanent redirect to the CS home page while practice services are off", async () => {
  assert.equal(PRACTICE_SERVICES_ENABLED, false);
  const res = await middleware(req("/cs-geetika-mittal/services"));
  assert.equal(res.status, 301);
  assert.equal(new URL(res.headers.get("location")).pathname, "/cs-geetika-mittal");
});

test("CS assets and look-alike paths are NOT intercepted (asset isolation)", async () => {
  const paths = [
    "/cs-geetika/og.png", "/cs-geetika/manifest.json", "/cs-geetika/favicon.svg", "/cs-geetika/favicon-32.png",
    "/cs-geetika/apple-touch-icon.png", "/cs-geetika/icon-192.png", "/cs-geetika/icon-512.png",
    "/cs-geetika.html", "/cs-geetika", "/cs-geetika-mittalx", "/cs-geetika-mittal.html", "/xcs-geetika-mittal",
  ];
  for (const ua of [BROWSER, WHATSAPP, GOOGLEBOT]) {
    for (const path of paths) {
      assert.equal(kind(await middleware(req(path, ua))), "next", `${ua.slice(0, 8)} ${path}`);
      assert.equal(isCsPath(path), false, path);
    }
  }
  assert.equal(shellFetches.length > 0, true, "sanity: earlier tests used the stub");
});

test("shop routes are unchanged: next(), and '/' behaves exactly as before", async () => {
  for (const path of ["/about", "/contact", "/cart", "/checkout", "/category/bedsheets", "/product/abc/some-slug", "/policies/shipping-policy", "/it-services", "/gifting", "/trending", "/admin/login", "/api/render", "/home.html", "/index.html", "/sitemap.xml"]) {
    for (const ua of [BROWSER, WHATSAPP]) assert.equal(kind(await middleware(req(path, ua))), "next", `${path}`);
  }
  assert.equal(kind(await middleware(req("/", BROWSER))), "rewrite:/home.html");
  assert.equal(kind(await middleware(req("/", WHATSAPP))), "rewrite:/api/render?path=/");
});

test("non-canonical hosts still redirect to the canonical host (CS path preserved)", async () => {
  const res = await middleware(req("/cs-geetika-mittal/contact", BROWSER, "https://mittal-collections-abc.vercel.app"));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://www.mittalcollections.com/cs-geetika-mittal/contact");
  const shop = await middleware(req("/about", BROWSER, "https://mittalcollections.com"));
  assert.equal(shop.status, 301);
  assert.equal(shop.headers.get("location"), "https://www.mittalcollections.com/about");
});

test("KILL SWITCH: with the switch off, CS URLs behave as before (SPA shell, bots via vercel.json) and the shop is untouched", async () => {
  shellFetches = [];
  for (const path of ["/cs-geetika-mittal", "/cs-geetika-mittal/contact", "/cs-geetika-mittal/services", "/cs-geetika-mittal/xyz"]) {
    for (const ua of [BROWSER, WHATSAPP]) assert.equal(kind(await handleRequest(req(path, ua), false)), "next", `${path}`);
  }
  assert.deepEqual(shellFetches, [], "no shell fetch when the switch is off");
  assert.equal(kind(await handleRequest(req("/", BROWSER), false)), "rewrite:/home.html");
  assert.equal(kind(await handleRequest(req("/", WHATSAPP), false)), "rewrite:/api/render?path=/");
  assert.equal(kind(await handleRequest(req("/cart", BROWSER), false)), "next");
  // render.js side of the switch: CS paths use index.html again when disabled
  assert.equal(shellPathFor("/cs-geetika-mittal", false), "/index.html");
  assert.equal(shellPathFor("/cs-geetika-mittal/contact", false), "/index.html");
  // and the client still has every CS route (incl. the CS not-found route) so the pages keep working
  const routes = read("src/cs-geetika/index.jsx");
  for (const needle of ['<Route index', 'path="contact"', 'path="services"', 'path="*"']) assert.ok(routes.includes(needle), needle);
});

test("render.js picks the CS shell for CS paths only", () => {
  for (const p of ["/cs-geetika-mittal", "/cs-geetika-mittal/contact", "/cs-geetika-mittal/xyz"]) assert.equal(shellPathFor(p), CS_SHELL_PATH, p);
  for (const p of ["/", "/about", "/category/bedsheets", "/cs-geetika/og.png", "/cs-geetika-mittalx"]) assert.equal(shellPathFor(p), "/index.html", p);
});

// ---- drift between the hand-kept copies --------------------------------------------------
test("middleware, render.js and the client agree on the CS page list, base path, shell path and kill switch", () => {
  assert.equal(CS_BASE, BASE_PATH);
  assert.deepEqual(CS_PAGES, CS_KNOWN_PATHS);
  assert.deepEqual(Object.keys(CS_REDIRECTS), [`${BASE_PATH}/services`]);
  assert.equal(CS_REDIRECTS[`${BASE_PATH}/services`], BASE_PATH);
  const render = read("api/render.js");
  assert.match(render, /const CS_SHELL_ENABLED = (true|false);/);
  assert.equal(render.match(/const CS_SHELL_ENABLED = (true|false);/)[1], String(CS_SHELL_ENABLED), "kill-switch copies differ");
  assert.ok(render.includes(`const CS_SHELL_PATH = "${CS_SHELL_PATH}";`));
  assert.ok(render.includes(`p === "${BASE_PATH}" || p.startsWith("${BASE_PATH}/")`));
  assert.equal(CS_SHELL_ENABLED, true, "ship with the switch ON (flip to false only as an emergency rollback)");
});

test("every CS page has a client route, and the client has the services redirect and a catch-all", () => {
  const routes = read("src/cs-geetika/index.jsx");
  assert.ok(routes.includes("<Route index"));
  for (const page of CS_PAGES.filter((p) => p !== CS_BASE)) {
    const segment = page.slice(CS_BASE.length + 1);
    assert.ok(routes.includes(`path="${segment}"`), `route for ${page}`);
  }
  assert.ok(routes.includes('path="services"') && routes.includes('path="*"'));
});

test("vercel.json: explicit bot-gated rewrite for every CS page, then a catch-all with a FIXED destination", () => {
  const v = JSON.parse(read("vercel.json"));
  const cs = v.rewrites.filter((r) => r.source.startsWith(CS_BASE));
  // every known page, plus /services (a redirect page), each with its own explicit rewrite, BEFORE the catch-all
  assert.deepEqual(
    cs.map((r) => r.source),
    [CS_BASE, `${CS_BASE}/services`, `${CS_BASE}/contact`, `${CS_BASE}/disclaimer`, `${CS_BASE}/links`, `${CS_BASE}/:path+`],
  );
  for (const page of [...CS_KNOWN_PATHS, `${CS_BASE}/services`]) {
    const r = cs.find((x) => x.source === page);
    assert.ok(r, `explicit rewrite for ${page}`);
    assert.equal(r.destination, `/api/render?path=${page}`, `destination of ${page}`);
    assert.ok(cs.indexOf(r) < cs.length - 1, `${page} must come before the catch-all`);
  }
  const ua = v.rewrites.find((r) => r.source === "/about").has[0].value;
  for (const r of cs) {
    assert.equal(r.has[0].key, "user-agent");
    assert.equal(r.has[0].value, ua, `${r.source} bot regex`);
  }
  // Production does NOT substitute a `:path+` parameter in a destination (found 2026-12-19: bots got 404 for every
  // sub-page that had no explicit rewrite). So no CS destination may depend on a parameter, and the catch-all sends
  // every unknown URL to a fixed, non-existent page that render.js answers with a genuine 404.
  for (const r of cs) assert.ok(!r.destination.includes(":"), `${r.source} destination must not use parameters`);
  assert.equal(cs.at(-1).destination, `/api/render?path=${CS_BASE}/not-found`);
  assert.ok(!CS_KNOWN_PATHS.includes(`${CS_BASE}/not-found`), "the catch-all target must never be a real page");
});

// Production-faithful bot routing: pick the rewrite exactly as Vercel does (first match, bot user agent), with a
// `:path+` parameter left LITERAL in the destination, then run the real render handler on the resulting path.
const resolveBotRenderPath = (pathname, ua) => {
  const v = JSON.parse(read("vercel.json"));
  const toRegex = (src) => new RegExp("^" + src.replace(/:path\+/g, "(.+)").replace(/:path\*/g, "(.*)").replace(/:[a-z]+\*?/g, "([^/]+)") + "$");
  for (const r of v.rewrites) {
    const m = pathname.match(toRegex(r.source));
    if (!m) continue;
    if (r.has && !r.has.every((c) => c.type !== "header" || new RegExp(c.value).test(ua))) continue;
    if (!r.destination.startsWith("/api/render")) continue;
    return r.destination.split("path=")[1].replace(/:path\*/, m[1] || "");
  }
  return null;
};
async function callRender(path, ua) {
  const out = { status: 200, body: "", redirectTo: null };
  const res = {
    setHeader() {},
    status(c) { out.status = c; return this; },
    send(b) { out.body = b; return this; },
    redirect(c, u) { out.status = c; out.redirectTo = u; },
  };
  await renderHandler({ query: { path }, headers: { "user-agent": ua, host: "www.mittalcollections.com" } }, res);
  return out;
}

test("bots (production-faithful rewrite resolution): every CS page is 200, /services 301, unknown URLs a genuine 404", async () => {
  for (const ua of [WHATSAPP, GOOGLEBOT]) {
    for (const page of CS_KNOWN_PATHS) {
      const target = resolveBotRenderPath(page, ua);
      assert.equal(target, page, `${ua.slice(0, 8)} ${page} reaches render with its own path`);
      const r = await callRender(target, ua);
      assert.equal(r.status, 200, `${ua.slice(0, 8)} ${page}`);
      assert.ok(/<title>[^<]*CS Geetika Mittal/.test(r.body), `${page} has its CS title`);
    }
    const services = await callRender(resolveBotRenderPath(`${CS_BASE}/services`, ua), ua);
    assert.equal(services.status, 301);
    for (const unknown of [`${CS_BASE}/zzz`, `${CS_BASE}/privacy`, `${CS_BASE}/a/b`, `${CS_BASE}/link`, `${CS_BASE}/disclaimers`]) {
      const target = resolveBotRenderPath(unknown, ua);
      assert.equal(target, `${CS_BASE}/not-found`, `${unknown} goes to the fixed not-found target`);
      const r = await callRender(target, ua);
      assert.equal(r.status, 404, `${unknown}`);
      assert.ok(r.body.includes("/cs-geetika/manifest.json"), "404 uses the CS shell");
    }
  }
  // browsers are never routed to render (middleware serves them)
  assert.equal(resolveBotRenderPath(`${CS_BASE}/links`, BROWSER), null);
});

test("build wiring: the build script runs build-cs-html after build-home-html", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts.build, /build-home-html\.mjs && node scripts\/build-cs-html\.mjs$/);
});

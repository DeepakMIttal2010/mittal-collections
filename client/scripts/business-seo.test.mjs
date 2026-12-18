import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// MCBP Phase 1: the five /business URLs must be wired into every place that
// makes a page discoverable, WITHOUT touching any pre-existing entry.
const PATHS = [
  "/business",
  "/business/website-development",
  "/business/sell-with-us",
  "/business/how-it-works",
  "/business/contact",
];
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("sitemap lists every business URL and keeps the existing ones", () => {
  const sitemap = read("api/sitemap.js");
  for (const p of PATHS) assert.ok(sitemap.includes(`"${p}",`), `sitemap missing ${p}`);
  for (const old of ["/", "/hi", "/contact", "/ghaziabad-home-furnishing-store", "/curtain-size-calculator"]) {
    assert.ok(sitemap.includes(`"${old}",`), `existing sitemap URL lost: ${old}`);
  }
});

test("vercel.json sends bots to the prerender for every business URL, and still parses", () => {
  const config = JSON.parse(read("vercel.json"));
  for (const p of PATHS) {
    const rule = config.rewrites.find((r) => r.source === p);
    assert.ok(rule, `no rewrite for ${p}`);
    assert.equal(rule.destination, `/api/render?path=${p}`);
    assert.ok(rule.has?.[0]?.value?.includes("Googlebot|Google") || rule.has?.[0]?.value?.includes("Google"));
  }
  for (const old of ["/contact", "/about", "/rewards", "/sitemap.xml"]) {
    assert.ok(config.rewrites.some((r) => r.source === old), `existing rewrite lost: ${old}`);
  }
});

test("prerender knows a title, description and breadcrumb for every business URL", () => {
  const render = read("api/render.js");
  for (const p of PATHS) assert.ok(render.includes(`"${p}": {`), `render.js STATIC_PAGES missing ${p}`);
});

test("business routes are registered before the catch-all NotFound", () => {
  const routes = read("src/routes/AppRoutes.jsx");
  const notFound = routes.indexOf('path="*"');
  for (const p of PATHS) {
    const at = routes.indexOf(`path="${p}"`);
    assert.ok(at > -1 && at < notFound, `${p} route missing or after NotFound`);
  }
});

test("client and server business category lists stay identical", () => {
  const clientSrc = read("src/config/businessConfig.js");
  const serverSrc = readFileSync(new URL("../../server/utils/businessEnquiryConfig.js", import.meta.url), "utf8");
  const values = (src, re) => [...src.matchAll(re)].map((m) => m[1]);
  const client = values(clientSrc.split("SELLER_BUSINESS_TYPES")[0], /value: "([^"]+)"/g);
  const server = values(serverSrc.split("ENQUIRY_TYPES")[0], /^\s+"([^"]+)",$/gm);
  assert.deepEqual(client, server);
});

test("Footer links to /business and the admin permission key matches on both sides", () => {
  assert.ok(read("src/components/Footer/Footer.jsx").includes('to="/business"'));
  assert.ok(read("src/config/adminPermissions.js").includes('key: "business-enquiries"'));
  const serverPerms = readFileSync(new URL("../../server/config/adminPermissions.js", import.meta.url), "utf8");
  assert.ok(serverPerms.includes('key: "business-enquiries"'));
});

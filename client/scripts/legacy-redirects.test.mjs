// The old short category URLs live in two places: vercel.json serves
// "/blankets", but "/blankets/" (trailing slash) skips that rule and is handled
// by the <Navigate> route in AppRoutes.jsx. Both must point to the same page.
//   node --test scripts/legacy-redirects.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

const vercelRedirects = Object.fromEntries(
  JSON.parse(read("vercel.json"))
    .redirects.filter((r) => /^\/[^/]+$/.test(r.source))
    .map((r) => [r.source, r.destination])
);

const routeRedirects = Object.fromEntries(
  [...read("src/routes/AppRoutes.jsx").matchAll(
    /<Route\s+path="(\/[^"/]+)"\s+element=\{<Navigate to="([^"]+)" replace \/>\}\s*\/>/g
  )].map((m) => [m[1], m[2]])
);

test("/blankets opens the Blankets category in both places", () => {
  assert.equal(vercelRedirects["/blankets"], "/category/blankets");
  assert.equal(routeRedirects["/blankets"], "/category/blankets");
});

test("vercel.json and AppRoutes.jsx agree on every short URL", () => {
  assert.ok(Object.keys(vercelRedirects).length > 0);
  assert.deepEqual(routeRedirects, vercelRedirects);
});

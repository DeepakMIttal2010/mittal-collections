// CS site visit log wiring (client side): the tracker is mounted on the CS
// layout only, never counts bots/owner browsers, sends no IP/city, and the
// admin page is Full Admin only. Server rules are in server/tests/cs-visit-log.test.js.
//   node --test scripts/cs-visit-tracker.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("CsLayout mounts the CS tracker; the shop tracker stays off CS paths", () => {
  assert.match(read("src/cs-geetika/CsLayout.jsx"), /<CsVisitTracker \/>/);
  assert.match(read("src/App.jsx"), /!isCsSite && <VisitTracker \/>/);
});

test("tracker skips webdriver and owner browsers, uses its own id, posts to the CS endpoint", () => {
  const src = read("src/cs-geetika/CsVisitTracker.jsx");
  assert.match(src, /navigator\.webdriver \|\| isInternalDevice\(\)/);
  assert.match(src, /cs_visitor_id/);
  assert.match(src, /\/cs-visits\/visit/);
  assert.doesNotMatch(src, /\/analytics\/visit/);
  assert.doesNotMatch(src, /mc_visitor_id/);
  const body = src.match(/body: JSON\.stringify\(\{[^}]*\}\)/)[0];
  assert.doesNotMatch(body, /userId|\bip\b|city/i);
  assert.match(body, /path: pathname, visitorId, entry, referrer/);
});

test("admin page and sidebar entry are Full Admin only", () => {
  assert.match(read("src/pages/admin/AdminCsVisits.jsx"), /user\?\.role === "admin" && !user\?\.adminRole/);
  assert.match(read("src/components/admin/AdminSidebar.jsx"), /\/admin\/cs-visits[^\n]*fullAdminOnly: true/);
  assert.match(read("src/routes/AppRoutes.jsx"), /path="cs-visits" element=\{<AdminCsVisits \/>\}/);
});

test("the tracker only counts real pages, never the CS not-found URLs", () => {
  const src = read("src/cs-geetika/CsVisitTracker.jsx");
  assert.match(src, /CS_KNOWN_PATHS\.includes\(/);
  assert.match(src, /!isKnownPage\(pathname\)/);
});

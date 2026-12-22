// Accounting Services visit log wiring (client side): the tracker is mounted on the Accounting
// layout only, the shop tracker is off on Accounting pages (CS stays excluded too, and the IT
// exclusion is its own, separate rule), the tracker never counts bots/owner
// browsers, sends no IP/city/user id and only the three campaign tags, and the
// admin page is Full Admin only. Server rules: server/tests/ac-visit-log.test.js.
//   node --test scripts/ac-visit-tracker.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { readOrCreateVisitorId, getBrowserStorage, getBrowserVisitorId, VISITOR_KEY, VISITOR_CREATED_KEY, VISITOR_MAX_AGE_MS } from "../src/accounting-services/acVisitorId.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const lineWith = (src, needle) => src.split("\n").find((l) => l.includes(needle));

test("AccountingLayout mounts the Accounting tracker once", () => {
  const layout = read("src/accounting-services/AccountingLayout.jsx");
  assert.equal((layout.match(/<AcVisitTracker \/>/g) || []).length, 1);
  assert.match(layout, /import AcVisitTracker from "\.\/AcVisitTracker"/);
  assert.match(layout, /<AcVisitTracker \/>/);
});

test("shop tracker: off on Accounting pages and CS, still on for everything else", () => {
  const line = lineWith(read("src/App.jsx"), "<VisitTracker />");
  assert.ok(line.includes("!isCsSite"), "CS exclusion is unchanged");
  assert.ok(line.includes("!isAccountingServicesPage"), "Accounting pages are excluded from the shop PageVisit");
  assert.ok(!line.includes("isAdmin"), "admin handling is untouched");
  assert.match(read("src/App.jsx"), /const isAccountingServicesPage = \/\^\\\/\(hi\\\/\)\?accounting-services\\\/\?\$\/\.test\(pathname\)/);
});

test("the shop tracker component itself is unchanged in behaviour (still records shop pages)", () => {
  const src = read("src/components/VisitTracker.jsx");
  assert.match(src, /recordVisit\(pathname, getVisitorId\(\), user\?\.id\)/);
  assert.doesNotMatch(src, /accounting-services|ac_visitor_id|ac-visits/);
});

test("tracker skips webdriver and owner browsers, uses its own id, posts to the Accounting endpoint", () => {
  const src = read("src/accounting-services/AcVisitTracker.jsx");
  assert.match(src, /navigator\.webdriver \|\| isInternalDevice\(\)/);
  assert.match(src, /getBrowserVisitorId\(\)/);
  assert.doesNotMatch(src, /readOrCreateVisitorId\(localStorage\)/, "the bare localStorage property must not be read outside a try/catch");
  assert.match(src, /\/ac-visits\/visit/);
  assert.doesNotMatch(src, /\/analytics\/visit|\/cs-visits/);
  assert.doesNotMatch(src, /mc_visitor_id|cs_visitor_id|randomUUID/);
  const id = read("src/accounting-services/acVisitorId.js");
  assert.match(id, /ac_visitor_id/);
  assert.match(id, /ac_visitor_created/);
  assert.doesNotMatch(id, /mc_visitor_id|cs_visitor_id/);
  assert.equal(VISITOR_KEY, "ac_visitor_id");
  assert.equal(VISITOR_CREATED_KEY, "ac_visitor_created");
});

// Minimal in-memory localStorage stand-in.
const fakeStorage = (init = {}, { blocked = false } = {}) => {
  const data = { ...init };
  return {
    data,
    getItem: (k) => {
      if (blocked) throw new Error("blocked");
      return k in data ? data[k] : null;
    },
    setItem: (k, v) => {
      if (blocked) throw new Error("blocked");
      data[k] = String(v);
    },
  };
};
const NOW = Date.UTC(2026, 11, 21);
const DAY = 24 * 60 * 60 * 1000;
let n = 0;
const makeId = () => `new-id-${++n}`;

test("visitor id: a new browser gets an id and a creation time", () => {
  const s = fakeStorage();
  const id = readOrCreateVisitorId(s, NOW, makeId);
  assert.equal(id, "new-id-1");
  assert.equal(s.data.ac_visitor_id, "new-id-1");
  assert.equal(s.data.ac_visitor_created, String(NOW));
});

test("visitor id: reused while younger than 365 days, and the creation time is not refreshed", () => {
  const created = NOW - 364 * DAY;
  const s = fakeStorage({ ac_visitor_id: "keep-me", ac_visitor_created: String(created) });
  assert.equal(readOrCreateVisitorId(s, NOW, makeId), "keep-me");
  assert.equal(s.data.ac_visitor_created, String(created));
});

test("visitor id: replaced at 365 days and after, with a fresh creation time", () => {
  for (const age of [VISITOR_MAX_AGE_MS, 366 * DAY, 800 * DAY]) {
    const s = fakeStorage({ ac_visitor_id: "old-id", ac_visitor_created: String(NOW - age) });
    const id = readOrCreateVisitorId(s, NOW, makeId);
    assert.notEqual(id, "old-id");
    assert.equal(s.data.ac_visitor_id, id);
    assert.equal(s.data.ac_visitor_created, String(NOW));
  }
});

test("visitor id: a missing, garbage or future creation time rotates the id (never keeps it forever)", () => {
  for (const created of [undefined, "", "abc", "0", "-5", String(NOW + 10 * DAY)]) {
    const init = { ac_visitor_id: "old-id" };
    if (created !== undefined) init.ac_visitor_created = created;
    const s = fakeStorage(init);
    const id = readOrCreateVisitorId(s, NOW, makeId);
    assert.notEqual(id, "old-id", `created=${created}`);
    assert.equal(s.data.ac_visitor_created, String(NOW));
  }
});

test("visitor id: blocked storage returns null (nothing is counted)", () => {
  assert.equal(readOrCreateVisitorId(fakeStorage({}, { blocked: true }), NOW, makeId), null);
});

// A window whose `localStorage` property itself throws (SecurityError), as in some restricted browser settings.
const throwingWindow = () => {
  const win = {};
  Object.defineProperty(win, "localStorage", {
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
  return win;
};

test("visitor id: the localStorage ACCESSOR throwing (not just getItem/setItem) returns null without throwing", () => {
  assert.equal(getBrowserStorage(throwingWindow()), null);
  assert.equal(getBrowserVisitorId(throwingWindow(), NOW, makeId), null);
  // a window with no localStorage at all behaves the same
  assert.equal(getBrowserVisitorId({}, NOW, makeId), null);
});

test("visitor id: a working window still gets an id through the accessor path", () => {
  const storage = fakeStorage();
  const id = getBrowserVisitorId({ localStorage: storage }, NOW, makeId);
  assert.ok(id);
  assert.equal(storage.data.ac_visitor_id, id);
  assert.equal(getBrowserVisitorId({ localStorage: storage }, NOW + DAY, makeId), id, "expiry behaviour unchanged");
});

test("tracker wraps ALL storage-touching work (incl. isInternalDevice and the localStorage access) in one try/catch", () => {
  const src = read("src/accounting-services/AcVisitTracker.jsx");
  const effect = src.slice(src.indexOf("useEffect(() => {"), src.indexOf("}, [pathname]);"));
  const tryAt = effect.indexOf("try {");
  const catchAt = effect.indexOf("} catch {");
  assert.ok(tryAt > -1 && catchAt > tryAt, "effect has an outer try/catch");
  for (const call of ["isInternalDevice()", "getBrowserVisitorId()", "isSessionEntry()", "fetch("]) {
    const at = effect.indexOf(call, tryAt); // search from the try block (comments above it also name these calls)
    assert.ok(at > tryAt && at < catchAt, `${call} must be inside the try block`);
  }
});

test("visitor id: the shop and CS ids are never read or written", () => {
  const s = fakeStorage({ mc_visitor_id: "shop-id", cs_visitor_id: "cs-id" });
  const id = readOrCreateVisitorId(s, NOW, makeId);
  assert.notEqual(id, "shop-id");
  assert.notEqual(id, "cs-id");
  assert.equal(s.data.mc_visitor_id, "shop-id");
  assert.equal(s.data.cs_visitor_id, "cs-id");
});

test("tracker sends no personal data: no IP, city, user id, email or phone; only the three campaign tags", () => {
  const src = read("src/accounting-services/AcVisitTracker.jsx");
  const body = src.match(/body: JSON\.stringify\(\{[^}]*\}\)/)[0];
  assert.doesNotMatch(body, /userId|\bip\b|city|email|mobile|phone|\bname\b/i);
  assert.match(body, /path: pathname, visitorId, entry, referrer: entry \? document\.referrer : "", \.\.\.tags/);
  // exactly the three agreed params are read from the query string, nothing else
  const reads = [...src.matchAll(/params\.get\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.deepEqual(reads, ["utm_source", "utm_medium", "utm_campaign"]);
  assert.doesNotMatch(src, /location\.search[^;]*(?:email|phone|mobile)/i);
  assert.doesNotMatch(src, /location\.href|location\.hash/);
  // tags are read only on a session entry
  assert.match(src, /const tags = entry \? readCampaignTags\(\) : \{\}/);
});

test("tracker only counts the two real Accounting pages", () => {
  const src = read("src/accounting-services/AcVisitTracker.jsx");
  assert.match(src, /AC_PATH_RE = \/\^\\\/\(\?:hi\\\/\)\?accounting-services\\\/\?\$\//);
  assert.match(src, /!AC_PATH_RE\.test\(pathname\)/);
});

test("admin page, route and sidebar entry are Full Admin only; CS entries are untouched", () => {
  assert.match(read("src/pages/admin/AdminAcVisits.jsx"), /user\?\.role === "admin" && !user\?\.adminRole/);
  const side = read("src/components/admin/AdminSidebar.jsx");
  assert.match(side, /\/admin\/ac-visits[^\n]*fullAdminOnly: true/);
  assert.match(side, /\/admin\/cs-visits[^\n]*CS Site Visits[^\n]*fullAdminOnly: true/);
  const routes = read("src/routes/AppRoutes.jsx");
  assert.match(routes, /path="ac-visits" element=\{<AdminAcVisits \/>\}/);
  assert.match(routes, /path="cs-visits" element=\{<AdminCsVisits \/>\}/);
  assert.match(read("src/services/adminAcVisitService.js"), /\/ac-visits\/report/);
});

test("admin page warns that figures can include duplicate or automated requests", () => {
  assert.match(read("src/pages/admin/AdminAcVisits.jsx"), /may include duplicate or automated requests that bypass traffic filters/);
});

test("CS and Accounting wiring is untouched", () => {
  assert.match(read("src/cs-geetika/CsLayout.jsx"), /<CsVisitTracker \/>/);
  assert.doesNotMatch(read("src/cs-geetika/CsVisitTracker.jsx"), /ac-visits|ac_visitor_id/);
  const acc = fs.readdirSync(new URL("../src", import.meta.url), { recursive: true }).filter((f) => /AccountingServices\.jsx$/.test(String(f)));
  for (const f of acc) assert.doesNotMatch(read(`src/${f}`), /AcVisitTracker|ac-visits/);
});

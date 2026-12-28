// Accounting Services landing page (/accounting-services, /hi/accounting-services):
// wording guards, enquiry payload, routing/SEO wiring, bot HTML, language-on-first-paint.
//   node --test scripts/accounting-services.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const cfg = await import("../src/config/accountingServices.js");
const lang = await import("../src/utils/languageFromPath.js");

// Every English/Hindi string the config exports, flattened.
const allText = (() => {
  const out = [];
  const walk = (v) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  for (const [k, v] of Object.entries(cfg)) if (/^AC_/.test(k) && typeof v !== "function") walk(v);
  return out.join("\n");
})();

test("no unsupported CA / certification / audit-service claims", () => {
  const banned = [
    /CA services/i,
    /chartered accountant (firm|services)/i,
    /certified (tax|accountant|consultant|professional)/i,
    /statutory audit services/i,
    /we (file|provide|offer)[^.\n]*(income tax return|itr|gst return)/i,
    /ICAI/,
  ];
  for (const re of banned) assert.ok(!re.test(allText), `banned wording ${re}`);
  // The boundary text must exist, so the limits are always stated.
  assert.match(allText, /not a CA firm/i);
});

test("pricing is a custom quote: no published amounts", () => {
  assert.ok(!/₹|\bRs\.?\s?\d|\bINR\b|per month|\/month/i.test(allText));
  assert.equal(cfg.AC_PRICING.label[0], "Custom Quote");
});

test("no invented testimonials or numeric proof", () => {
  assert.ok(!/\d+\+?\s*(clients|customers|years)/i.test(allText));
  assert.ok(!/testimonial|rated|★/i.test(allText));
});

test("every config pair has an English and a Hindi text", () => {
  for (const group of [cfg.AC_WHO, cfg.AC_BUSINESS_TYPES, cfg.AC_SERVICE_OPTIONS]) {
    for (const [en, hi] of group) {
      assert.ok(en && hi, "missing translation");
      assert.match(hi, /[ऀ-ॿ]|Tally|GST|MIS/, `Hindi text looks untranslated: ${hi}`);
    }
  }
  for (const f of cfg.AC_FAQS) assert.equal(f.length, 4);
  for (const w of [...cfg.AC_WHY, ...cfg.AC_STEPS]) assert.equal(w.length, 4);
  for (const t of [cfg.AC_TITLE, cfg.AC_DESCRIPTION]) assert.ok(t.en && t.hi);
});

test("WhatsApp uses the shared business line, defined once", () => {
  const url = cfg.buildAcWhatsAppUrl();
  assert.ok(url.startsWith("https://wa.me/919711208074?text="));
  assert.match(decodeURIComponent(url.split("?text=")[1]), /Accounting & Bookkeeping/);
  for (const f of ["src/pages/AccountingServices.jsx", "src/config/accountingServices.js", "api/render.js", "api/sitemap.js"]) {
    assert.ok(!read(f).includes("9711208074"), `${f} must not hardcode the number`);
  }
  const page = read("src/pages/AccountingServices.jsx");
  assert.ok(!page.includes("settingsService") && !page.includes("utils/whatsapp"));
});

test("Accounting Services does not depend on the IT Services module; the number lives in businessContact.js only", async () => {
  const importsOf = (f) => [...read(f).matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']/gms)].map((m) => m[1]);
  for (const f of ["src/config/accountingServices.js", "src/pages/AccountingServices.jsx", "src/accounting-services/AccountingLayout.jsx", "src/accounting-services/index.jsx"]) {
    const bad = importsOf(f).filter((i) => /itServices|ITServices|it-services/i.test(i));
    assert.deepEqual(bad, [], `${f} must not import the IT Services module`);
  }
  assert.ok(importsOf("src/config/accountingServices.js").some((i) => i.endsWith("businessContact.js")));
  // businessContact.js is contact details only: number + link builder, no section content, no imports
  const bc = await import("../src/config/businessContact.js");
  assert.deepEqual(Object.keys(bc).sort(), ["BUSINESS_WHATSAPP_NUMBER", "buildBusinessWhatsAppUrl"]);
  assert.deepEqual(importsOf("src/config/businessContact.js"), []);
  assert.equal(bc.BUSINESS_WHATSAPP_NUMBER, "919711208074");
  // the number is written in exactly one config file; IT keeps its old exports with the same values
  const it = await import("../src/config/itServices.js");
  assert.equal(it.IT_WHATSAPP_NUMBER, bc.BUSINESS_WHATSAPP_NUMBER);
  assert.ok(!/["']919711208074["']/.test(read("src/config/itServices.js")) && !/["']919711208074["']/.test(read("src/config/accountingServices.js")));
  // both sections link to the same line, each with its own message text
  const [acUrl, itUrl] = [cfg.buildAcWhatsAppUrl(), it.buildItWhatsAppUrl()];
  assert.equal(acUrl.split("?")[0], itUrl.split("?")[0]);
  assert.notEqual(acUrl, itUrl);
  assert.equal(acUrl, bc.buildBusinessWhatsAppUrl(cfg.AC_WHATSAPP_MESSAGE));
  assert.equal(itUrl, bc.buildBusinessWhatsAppUrl(it.IT_WHATSAPP_MESSAGE));
});

test("enquiry payload fits the existing /contact API and carries no documents", () => {
  const p = cfg.buildAcEnquiryPayload({
    name: "Ravi", businessName: "Ravi Traders", mobile: "9876543210", email: "r@x.in",
    businessType: "Retail shop", service: "Tally Prime entry / maintenance", details: "Need monthly entry",
  });
  assert.deepEqual(Object.keys(p).sort(), ["email", "message", "mobile", "name", "subject"]);
  assert.equal(p.subject, "Accounting Services Enquiry");
  for (const needle of ["Ravi Traders", "Retail shop", "Tally Prime entry", "Need monthly entry"]) assert.match(p.message, new RegExp(needle));
  const page = read("src/pages/AccountingServices.jsx");
  assert.ok(!/type="file"/.test(page), "no file upload on the public form");
  assert.ok(!/\b(pan|gstin|aadhaar|bank account)\b[^.\n]*(input|name=)/i.test(page));
  assert.ok(page.includes("submitContactMessage"));
  assert.ok(page.includes('name="website"'), "honeypot present");
});

test("enquiry attempts carry an optional requestId, never shown in the message", () => {
  const base = { name: "A", businessName: "B", mobile: "9876543210", email: "a@b.in", businessType: "Trader", service: "MIS", details: "d" };
  const id = "5b9f2c1e-8a47-4c3d-9e10-0a1b2c3d4e5f";
  assert.equal(cfg.buildAcEnquiryPayload(base, id).requestId, id);
  assert.ok(!cfg.buildAcEnquiryPayload(base, id).message.includes(id));
  assert.ok(!("requestId" in cfg.buildAcEnquiryPayload(base, null)));
  assert.match(cfg.newAcRequestId(), /^[0-9a-f-]{36}$/);
});

test("the form keeps one requestId per attempt (kept on failure, renewed after success)", () => {
  const page = read("src/pages/AccountingServices.jsx");
  assert.match(page, /const requestIdRef = useRef\(newAcRequestId\(\)\)/);
  const start = page.indexOf("if (res?.success) {");
  const mid = page.indexOf("} else {", start);
  assert.match(page.slice(start, mid), /requestIdRef\.current = newAcRequestId\(\)/);
  assert.doesNotMatch(page.slice(mid, page.indexOf("const url", mid)), /newAcRequestId/);
});

test("routes, sitemap, vercel rewrites, bot prerender are wired for en + hi", () => {
  // The routes now live in the standalone Accounting site (src/accounting-services/index.jsx), mounted outside
  // the shop MainLayout the same way IT Services is. See accounting-layout.test.mjs.
  const routes = read("src/accounting-services/index.jsx");
  assert.match(routes, /path="\/accounting-services"/);
  assert.match(routes, /path="\/hi\/accounting-services"/);
  const sitemap = read("api/sitemap.js");
  assert.match(sitemap, /"\/accounting-services"/);
  assert.match(sitemap, /"\/hi\/accounting-services"/);
  const vercel = JSON.parse(read("vercel.json"));
  for (const p of ["/accounting-services", "/hi/accounting-services"]) {
    const r = vercel.rewrites.find((x) => x.source === p);
    assert.ok(r, `vercel rewrite for ${p}`);
    assert.equal(r.destination, `/api/render?path=${p}`);
    assert.ok(r.has?.[0]?.key === "user-agent");
  }
  assert.match(read("api/render.js"), /path === "\/accounting-services" \|\| path === "\/hi\/accounting-services"/);
});

test("language is the URL's on first paint (no flip), English and Hindi", () => {
  assert.equal(lang.initialLanguage("/accounting-services", "hi"), "en");
  assert.equal(lang.initialLanguage("/hi/accounting-services", "en"), "hi");
  assert.equal(lang.isBilingualPath("/accounting-services"), true);
  assert.equal(lang.isBilingualPath("/hi/accounting-services"), true);
  assert.equal(lang.isBilingualPath("/hi/accounting-services/x"), false);
  // hindiPath.js keeps its own copy of the list: it must include the page too.
  assert.match(read("src/utils/hindiPath.js"), /accounting-services/);
});

test("shop floating widgets are hidden on both accounting URLs and still on IT ones (exact regexes)", () => {
  const app = read("src/App.jsx");
  const grab = (name) => {
    const m = app.match(new RegExp(`const ${name} = (\\/.*\\/)\\.test\\(pathname\\)`));
    assert.ok(m, `${name} regex present`);
    return eval(m[1]);
  };
  const it = grab("isItServicesPage");
  const acc = grab("isAccountingServicesPage");
  for (const p of ["/it-services", "/hi/it-services"]) assert.ok(it.test(p) && !acc.test(p), p);
  for (const p of ["/accounting-services", "/hi/accounting-services", "/accounting-services/"]) assert.ok(acc.test(p) && !it.test(p), p);
  for (const p of ["/", "/category/bedsheets", "/accounting-services/x", "/business", "/hi"]) assert.ok(!it.test(p) && !acc.test(p), p);
  const wa = app.match(/<WhatsAppButton \/>/g) || [];
  assert.equal(wa.length, 1);
  // with its own layout (no shop chrome) the page hides ALL shop floating widgets, exactly like IT Services
  const lines = app.split("\n");
  for (const w of ["BackToTopButton", "WhatsAppButton", "CompareBar"]) {
    const line = lines.find((l) => l.includes(`<${w} />`));
    assert.ok(line && line.includes("!isItServicesPage") && line.includes("!isAccountingServicesPage"), `${w} hidden on IT and accounting pages`);
  }
  // Accounting has its own visit log (ac-visit-tracker.test.mjs); the shop PageVisit tracker is off on its pages.
  assert.ok(lines.find((l) => l.includes("<VisitTracker />") && l.includes("!isAccountingServicesPage")), "shop tracker is off on Accounting pages");
});

test("business hub and footer link to the new page; footer still has one /business link", () => {
  assert.match(read("src/pages/business/BusinessHome.jsx"), /\/accounting-services/);
  const footer = read("src/components/Footer/Footer.jsx");
  assert.match(footer, /accounting-services/);
  assert.equal((footer.match(/to="\/business"/g) || []).length, 1);
});

// Real bot HTML from api/render.js (same harness as it-services.test.mjs).
process.env.VITE_API_URL = "https://api.test";
const { default: handler } = await import("../api/render.js");
const SHELL = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
globalThis.fetch = async (url) => {
  if (String(url) === "https://www.mittalcollections.com/index.html") return { ok: true, status: 200, text: async () => SHELL };
  throw new Error(`unexpected fetch ${url}`);
};
const botHtml = async (path) => {
  let status = 200;
  let body = "";
  const res = { setHeader() {}, status(c) { status = c; return res; }, send(b) { body = b; }, redirect(c, u) { status = c; body = u; } };
  await handler({ query: { path }, headers: { "user-agent": "Googlebot/2.1", host: "www.mittalcollections.com" } }, res);
  return { status, body };
};

for (const [path, l, hi] of [["/accounting-services", "en", false], ["/hi/accounting-services", "hi", true]]) {
  test(`bot HTML for ${path} carries the full landing page`, async () => {
    const { status, body } = await botHtml(path);
    const i = hi ? 1 : 0;
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const has = (t) => body.includes(esc(t)) || body.includes(t);
    assert.equal(status, 200);
    assert.match(body, new RegExp(`<html[^>]*lang="${l}"`));
    assert.equal((body.match(/<h1>/g) || []).length, 1);
    assert.equal((body.match(/^\s*<title>/gm) || []).length, 1);
    assert.equal((body.match(/rel="canonical"/g) || []).length, 1);
    assert.ok(body.includes(`rel="canonical" href="https://www.mittalcollections.com${path}"`));
    for (const x of ["en", "hi", "x-default"]) assert.match(body, new RegExp(`hreflang="${x}"`));
    assert.ok(has(cfg.AC_HERO.h1[i]));
    for (const s of cfg.AC_SERVICES) assert.ok(has(s.title[i]), s.title[i]);
    for (const x of [...cfg.AC_WHO, ...cfg.AC_WHY, ...cfg.AC_STEPS, ...cfg.AC_FAQS]) assert.ok(has(x[i]), x[i]);
    assert.ok(has(cfg.AC_PRICING.text[i]));
    assert.ok(has(cfg.AC_BOUNDARY.note[i]));
    assert.match(body, /"@type":"FAQPage"/);
    assert.match(body, /"@type":"ProfessionalService"/);
    assert.match(body, /"@type":"BreadcrumbList"/);
    assert.ok(body.includes("wa.me/919711208074"));
  });
}

test("IT Services bot page is unchanged by the new branch", async () => {
  const { status, body } = await botHtml("/it-services");
  assert.equal(status, 200);
  assert.ok(body.includes("rel=\"canonical\" href=\"https://www.mittalcollections.com/it-services\""));
  assert.ok(!body.includes("Accounting & Bookkeeping"));
});

// ---- Owner/reviewer corrections (2026-12-18) ----
const DOC_EN = "Document-sharing arrangements will be agreed with each client before any financial documents are exchanged.";
const DOC_HI = "फ़ाइनेंशियल दस्तावेज़ साझा करने से पहले हर क्लाइंट के साथ साझा करने का तरीका तय किया जाएगा।";
const pageSrc = read("src/pages/AccountingServices.jsx");

test("owner-experience, absolute-privacy and secure-sharing claims are gone", () => {
  const everything = `${allText}\n${pageSrc}`;
  for (const re of [
    /done it for years/i, /सालों/, /for years/i,
    /do not share (them|your records) with anyone/i, /किसी और से साझा नहीं/,
    /safe (way|method)/i, /secure (way|method|portal|upload)/i, /सुरक्षित तरीका/,
    /we (provide|offer) a (safe|secure)/i,
    /end-to-end|encrypt/i,
  ]) assert.ok(!re.test(everything), `banned wording ${re}`);
});

test("approved experience wording is present in English and Hindi", () => {
  assert.equal(
    cfg.AC_WHY[0][2],
    "Accounting and bookkeeping support backed by practical experience with Tally and business accounts.",
  );
  assert.match(cfg.AC_WHY[0][3], /Tally/);
  assert.match(cfg.AC_WHY[0][3], /व्यावहारिक अनुभव/);
});

test("document-sharing line is the approved neutral wording, in EN and HI, everywhere it appears", () => {
  const en = allText.split(DOC_EN).length - 1;
  const hi = allText.split(DOC_HI).length - 1;
  // step 3 + privacy FAQ in the config (the form warning lives in the page and is checked below)
  assert.equal(en, 2, "English sentence count in config");
  assert.equal(hi, 2, "Hindi sentence count in config");
  assert.ok(pageSrc.includes(DOC_EN) && pageSrc.includes(DOC_HI), "form warning uses the same sentence");
});

test("privacy FAQ states confidential handling, agreed purpose, and consent-or-law sharing", () => {
  const faq = cfg.AC_FAQS.find((f) => /private/i.test(f[0]));
  assert.ok(faq, "privacy FAQ exists");
  assert.match(faq[2], /confidentially/);
  assert.match(faq[2], /only for agreed service purposes/);
  assert.match(faq[2], /with the client's consent or where legally required/);
  assert.match(faq[3], /गोपनीय/);
  assert.match(faq[3], /सहमति/);
  assert.match(faq[3], /कानूनन/);
});

test("typed form data survives a visit to the privacy page, in memory only", () => {
  assert.match(pageSrc, /useState\(\(\) => draft\.form\)/);
  assert.match(pageSrc, /draft\.form = form;\n  \}, \[form\]\)/);
  assert.match(pageSrc, /setStatus\("sent"\);\n\s+setForm\(EMPTY\)/, "cleared after a successful send");
  assert.doesNotMatch(pageSrc, /localStorage|sessionStorage|indexedDB|document\.cookie/);
});

test("privacy link points at the real policy route and opens in the same tab; no placeholder href", () => {
  assert.match(pageSrc, /to=\{AC_PRIVACY_PATH\}/);
  assert.match(read("src/routes/AppRoutes.jsx"), /path="\/policies\/:slug"/);
  assert.ok(!/href="#"|to="#"/.test(pageSrc));
  assert.match(pageSrc, /गोपनीयता नीति/);
});

test("every English string has a Hindi counterpart of the same shape (pairs/quads)", () => {
  for (const s of cfg.AC_SERVICES) { assert.equal(s.title.length, 2); for (const p of s.points) assert.equal(p.length, 2); }
  for (const b of [cfg.AC_BOUNDARY.does, cfg.AC_BOUNDARY.needs]) { assert.equal(b.title.length, 2); for (const x of b.items) assert.equal(x.length, 2); }
  assert.equal(cfg.AC_BOUNDARY.note.length, 2);
  assert.equal(cfg.AC_PRICING.text.length, 2);
  // Hindi side must actually contain Devanagari wherever English does
  for (const f of cfg.AC_FAQS) assert.match(f[1] + f[3], /[\u0900-\u097F]/);
  for (const w of [...cfg.AC_WHY, ...cfg.AC_STEPS]) assert.match(w[1] + w[3], /[\u0900-\u097F]/);
});

// ---- PR-1 remaining work (owner-approved 2026-12-19): Delhi NCR meetings, areaServed, footer order ----
const MEET_EN = "In-person meetings are available across Delhi NCR by prior appointment, subject to availability. Remote services are also available across India.";
const MEET_HI = "दिल्ली-NCR में पूर्व नियुक्ति और उपलब्धता के आधार पर व्यक्तिगत बैठक की सुविधा उपलब्ध है। पूरे भारत में रिमोट सेवाएँ भी उपलब्ध हैं।";
const count = (hay, needle) => hay.split(needle).length - 1;

test("owner-approved Delhi NCR meeting sentence is used exactly, in English and in Hindi", () => {
  // one 'why' card + the 'Do you work only in Ghaziabad?' FAQ
  assert.equal(count(allText, MEET_EN), 2, "English sentence count");
  assert.equal(count(allText, MEET_HI), 2, "Hindi sentence count");
  const why = cfg.AC_WHY.find((w) => w[2] === MEET_EN);
  assert.ok(why && why[3] === MEET_HI, "'why' card carries the EN and HI sentence together");
  const faq = cfg.AC_FAQS.find((f) => /only in Ghaziabad/i.test(f[0]));
  assert.ok(faq && faq[2].includes(MEET_EN) && faq[3].includes(MEET_HI), "FAQ answer carries the EN and HI sentence");
});

test("in-person wording appears only inside the approved sentence", () => {
  const everything = `${allText}\n${pageSrc}`;
  assert.equal(count(everything.toLowerCase(), "in-person"), count(everything, MEET_EN), "'in-person' only within the approved English sentence");
  assert.equal(count(everything, "व्यक्तिगत बैठक"), count(everything, MEET_HI), "Hindi 'meeting' only within the approved Hindi sentence");
  for (const re of [/on[- ]?site/i, /visit you/i, /local in NCR/i, /home visit/i]) assert.ok(!re.test(everything), `unapproved wording ${re}`);
});

test("no free-meeting, free-visit or travel-charge promise (see the separate free-consultation guard below)", () => {
  const everything = `${allText}\n${pageSrc}`;
  for (const re of [
    /free (meeting|visit|travel|home|in-person)/i, /(meeting|visit)s? (is|are) free/i, /complimentary (meeting|visit)/i,
    /travel/i, /conveyance/i, /transport (charge|cost)/i, /charges? (apply|applicable|extra)/i,
    /मुफ़्त (बैठक|मीटिंग|विज़िट|यात्रा)/, /यात्रा/, /आने-जाने/,
  ]) assert.ok(!re.test(everything), `unapproved promise ${re}`);
});

const walkKeys = (v, out = []) => {
  if (Array.isArray(v)) v.forEach((x) => walkKeys(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); walkKeys(x, out); }
  return out;
};

for (const hi of [false, true]) {
  test(`JSON-LD areaServed (${hi ? "hi" : "en"}): Ghaziabad city, Delhi NCR area, India country; valid JSON; no address or geo`, () => {
    const url = `https://www.mittalcollections.com${hi ? "/hi" : ""}/accounting-services`;
    const blocks = cfg.buildAcJsonLd(hi, url, "https://www.mittalcollections.com");
    assert.deepEqual(JSON.parse(JSON.stringify(blocks)), blocks, "serialises to valid JSON without loss");
    const prof = blocks.find((b) => b["@type"] === "ProfessionalService");
    assert.deepEqual(prof.areaServed, [
      { "@type": "City", name: "Ghaziabad" },
      { "@type": "AdministrativeArea", name: "Delhi NCR" },
      { "@type": "Country", name: "India" },
    ]);
    const keys = walkKeys(blocks).map((k) => k.toLowerCase());
    for (const bad of ["address", "streetaddress", "postalcode", "geo", "latitude", "longitude", "telephone", "containedinplace", "hasmap", "aggregaterating", "review", "pricerange"]) {
      assert.ok(!keys.includes(bad), `JSON-LD must not contain ${bad}`);
    }
  });
}

test("bot HTML JSON-LD carries the same areaServed (EN + HI) and stays valid JSON", async () => {
  for (const path of ["/accounting-services", "/hi/accounting-services"]) {
    const { body } = await botHtml(path);
    const blocks = [...body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => { const j = JSON.parse(m[1]); return Array.isArray(j) ? j : [j]; });
    const prof = blocks.find((b) => b["@type"] === "ProfessionalService");
    assert.deepEqual(prof.areaServed.map((a) => `${a["@type"]}:${a.name}`), ["City:Ghaziabad", "AdministrativeArea:Delhi NCR", "Country:India"], path);
  }
});

test("footer: IT, Accounting and /business links exactly once; IT immediately before Accounting; labels and CMS block untouched", () => {
  const footer = read("src/components/Footer/Footer.jsx");
  const IT = 'to={isHindi ? "/hi/it-services" : "/it-services"}';
  const AC = 'to={isHindi ? "/hi/accounting-services" : "/accounting-services"}';
  assert.equal(count(footer, IT), 1, "IT link once");
  assert.equal(count(footer, AC), 1, "Accounting link once");
  assert.equal(count(footer, 'to="/business"'), 1, "/business link once");
  assert.ok(footer.indexOf(IT) < footer.indexOf(AC), "IT before Accounting");
  assert.match(
    footer,
    /\/it-services"\}[\s\S]*?<\/Link>\s*<\/li>\s*<li>\s*<Link\s+to=\{isHindi \? "\/hi\/accounting-services"/,
    "Accounting is the very next list item after IT",
  );
  assert.ok(footer.includes('t("For Businesses", "बिज़नेस के लिए")'), "/business label unchanged in PR-1");
  assert.ok(footer.includes('t("IT Services", "आईटी सेवाएँ")'), "existing IT link text unchanged");
  assert.ok(footer.includes("footerLinks.map"), "CMS-driven link block still present");
  assert.ok(!/["']Contact Us["']/.test(footer), "no hardcoded Contact Us (it comes from the CMS list)");
});

test("IT Services page SEO data is untouched: no Delhi NCR / accounting content in its JSON-LD or bot HTML", async () => {
  const it = cfg && (await import("../src/config/itServices.js"));
  const ld = JSON.stringify(it.buildItJsonLd(false, "https://www.mittalcollections.com/it-services", "https://www.mittalcollections.com"));
  assert.ok(!/Delhi NCR|AdministrativeArea|Accounting/i.test(ld));
  const { body } = await botHtml("/it-services");
  assert.ok(!/Delhi NCR|AdministrativeArea/i.test(body));
  assert.equal((body.match(/"@type":"ProfessionalService"/g) || []).length, 1);
});

// ---- Free-consultation wording removed everywhere (owner + reviewer, 2026-12-19) ----
// No free-consultation commitment has been approved, so none may appear: not in the page, the shell,
// the shared copy, the metadata, the JSON-LD or the bot-rendered HTML.
const FREE_CONSULT = /free[\s-]*(initial[\s-]*)?(consult|advice|assessment|review)|complimentary[\s-]*consult|no[\s-]*cost[\s-]*consult|फ्री\s*(कंसल्टेशन|परामर्श|सलाह)|मुफ़्त\s*(कंसल्टेशन|परामर्श|सलाह)|निःशुल्क\s*(कंसल्टेशन|परामर्श|सलाह)/i;

test("no free-consultation promise remains in the shared copy, the page source or the layout", () => {
  for (const [name, text] of [["config copy", allText], ["AccountingServices.jsx", pageSrc], ["AccountingLayout.jsx", read("src/accounting-services/AccountingLayout.jsx")]]) {
    const m = text.match(FREE_CONSULT);
    assert.ok(!m, `${name} still contains "${m && m[0]}"`);
  }
});

test("bot HTML (title, description, body and JSON-LD) in English and Hindi has no free-consultation promise", async () => {
  for (const path of ["/accounting-services", "/hi/accounting-services"]) {
    const { body } = await botHtml(path);
    const m = body.match(FREE_CONSULT);
    assert.ok(!m, `${path} bot HTML still contains "${m && m[0]}"`);
  }
});

test("the four approved replacements are in place, EN and HI, and the form behaviour is untouched", async () => {
  // 1. hero button and 4. form submit button
  const sendEnquiry = pageSrc.split('t("Send Enquiry", "पूछताछ भेजें")').length - 1;
  assert.equal(sendEnquiry, 2, "hero button + form submit button use the approved wording");
  assert.match(pageSrc, /href="#enquiry"[^>]*>\s*\{t\("Send Enquiry", "पूछताछ भेजें"\)\}/, "hero button still points at the form");
  assert.match(pageSrc, /status === "sending" \? t\("Sending…", "भेज रहे हैं…"\) : t\("Send Enquiry", "पूछताछ भेजें"\)/, "submit button keeps its sending state");
  // 2. enquiry heading
  assert.deepEqual(cfg.AC_HEADINGS.enquiry, ["Send Your Enquiry", "अपनी पूछताछ भेजें"]);
  // 3. how-it-works step 1 title (text unchanged)
  assert.deepEqual(cfg.AC_STEPS[0].slice(0, 2), ["Enquiry", "पूछताछ"]);
  assert.match(cfg.AC_STEPS[0][2], /Tell us about your business/);
  // heading and step title are also what bots get
  const en = (await botHtml("/accounting-services")).body;
  const hi = (await botHtml("/hi/accounting-services")).body;
  assert.ok(en.includes("Send Your Enquiry") && en.includes(">Enquiry<"));
  assert.ok(hi.includes("अपनी पूछताछ भेजें") && hi.includes(">पूछताछ<"));
  // form behaviour, validation inputs and API payload are untouched
  for (const needle of ["onSubmit={onSubmit}", "buildAcEnquiryPayload(form, requestIdRef.current)", "submitContactMessage", 'name="website"', 'name="businessName"', 'name="businessType"', 'name="service"', 'name="details"', "required"]) {
    assert.ok(pageSrc.includes(needle), needle);
  }
});

// IT Services landing page (/it-services, /hi/it-services): dedicated WhatsApp
// config, enquiry payload, routing/SEO wiring, and isolation from the shop's
// WhatsApp settings.
//   node --test scripts/it-services.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const cfg = await import("../src/config/itServices.js");

test("dedicated IT WhatsApp number and link", () => {
  assert.equal(cfg.IT_WHATSAPP_NUMBER, "919711208074");
  const url = cfg.buildItWhatsAppUrl();
  assert.ok(url.startsWith("https://wa.me/919711208074?text="));
  assert.equal(
    decodeURIComponent(url.split("?text=")[1]),
    "Hello Mittal Collections, I am interested in your IT Services. Please share more details about your services and pricing.",
  );
});

test("the number is defined once, only in the config", () => {
  for (const f of ["src/pages/ITServices.jsx", "api/render.js", "api/sitemap.js"]) {
    assert.ok(!read(f).includes("9711208074"), `${f} must not hardcode the number`);
  }
});

test("IT page never uses the shop WhatsApp settings", () => {
  const page = read("src/pages/ITServices.jsx");
  assert.ok(!page.includes("settingsService"));
  assert.ok(!page.includes("utils/whatsapp"));
});

test("enquiry payload maps to the existing /contact API shape", () => {
  const p = cfg.buildEnquiryPayload({
    name: "Ravi", businessName: "Ravi Traders", mobile: "+91 9876543210", country: "India",
    email: "r@x.in", service: "E-commerce Website", budget: "50k-1L", details: "Need a store",
  });
  assert.deepEqual(Object.keys(p).sort(), ["email", "message", "mobile", "name", "subject"]);
  assert.equal(p.subject, "IT Services Enquiry");
  assert.match(p.message, /Country: India/);
  assert.match(p.message, /Ravi Traders/);
  assert.match(p.message, /E-commerce Website/);
  assert.match(p.message, /50k-1L/);
  assert.match(p.message, /Need a store/);
});

test("routes, sitemap, bot prerender are wired for en + hi", () => {
  const itRoutes = read("src/it-services/index.jsx");
  assert.match(itRoutes, /path="\/it-services"/);
  assert.match(itRoutes, /path="\/hi\/it-services"/);
  const sitemap = read("api/sitemap.js");
  assert.match(sitemap, /"\/it-services"/);
  assert.match(sitemap, /"\/hi\/it-services"/);
  const vercel = read("vercel.json");
  assert.match(vercel, /path=\/it-services"/);
  assert.match(vercel, /path=\/hi\/it-services"/);
  const render = read("api/render.js");
  assert.match(render, /path === "\/it-services" \|\| path === "\/hi\/it-services"/);
});

// Real bot HTML from api/render.js; same harness as render-new-arrivals.test.mjs
// (SPA shell served from a stubbed fetch, no API data needed for these pages).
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
  await handler(
    { query: { path }, headers: { "user-agent": "Googlebot/2.1", host: "www.mittalcollections.com" } },
    res,
  );
  return { status, body };
};

for (const [path, lang, hi] of [["/it-services", "en", false], ["/hi/it-services", "hi", true]]) {
  test(`bot HTML for ${path} carries the full landing page`, async () => {
    const { status, body } = await botHtml(path);
    const i = hi ? 1 : 0;
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const has = (t) => body.includes(esc(t)) || body.includes(t);
    assert.equal(status, 200);
    assert.match(body, new RegExp(`<html[^>]*lang="${lang}"`));
    assert.equal((body.match(/<h1>/g) || []).length, 1);
    // a real <title> element starts its own line; the shell's comments only mention it mid-line
    assert.equal((body.match(/^\s*<title>/gm) || []).length, 1);
    assert.equal((body.match(/rel="canonical"/g) || []).length, 1);
    assert.ok(body.includes(`rel="canonical" href="https://www.mittalcollections.com${path}"`));
    for (const l of ["en", "hi", "x-default"]) assert.match(body, new RegExp(`hreflang="${l}"`));
    // every service, step, why, project and FAQ heading from the shared config
    for (const s of cfg.IT_SERVICES) assert.ok(has(s.title[i]), s.title[i]);
    for (const x of [...cfg.IT_WHY, ...cfg.IT_STEPS, ...cfg.IT_PROJECTS, ...cfg.IT_FAQS]) assert.ok(has(x[i]), x[i]);
    assert.match(body, /"@type":"FAQPage"/);
    assert.match(body, /"@type":"ProfessionalService"/);
    assert.ok(body.includes("wa.me/919711208074"));
  });
}

test("footer links to the IT Services page in both languages", () => {
  const footer = read("src/components/Footer/Footer.jsx");
  assert.match(footer, /to=\{isHindi \? "\/hi\/it-services" : "\/it-services"\}/);
  assert.ok(footer.includes('t("IT Services", "आईटी सेवाएँ")'));
  // not added to the main header navigation or the homepage
  for (const f of ["src/components/Header", "src/components/Navbar", "src/components/MegaMenu.jsx", "src/components/MobileMenu.jsx", "src/pages/Home.jsx"]) {
    const files = fs.statSync(new URL(`../${f}`, import.meta.url)).isDirectory()
      ? fs.readdirSync(new URL(`../${f}/`, import.meta.url)).map((n) => `${f}/${n}`)
      : [f];
    for (const file of files) assert.ok(!/it-services/.test(read(file)), `${file} must not link to it-services`);
  }
});

// ---- Global market direction (worldwide, not India-only) ----
const ALL_COPY = () => JSON.stringify([cfg.IT_TITLE, cfg.IT_DESCRIPTION, cfg.IT_HERO, cfg.IT_HEADINGS, cfg.IT_WHY, cfg.IT_STEPS, cfg.IT_PROJECTS, cfg.IT_FAQS, cfg.IT_SERVICES]);

test("public copy is not India-only", () => {
  const copy = ALL_COPY();
  for (const banned of [/across India/i, /Indian/i, /UPI/, /\bCOD\b/, /Ghaziabad/i, /₹/, /भारतीय/, /गाज़ियाबाद/, /पूरे भारत/]) {
    assert.ok(!banned.test(copy), `copy must not match ${banned}`);
  }
});

test("hero and SEO say worldwide", () => {
  // (the page <title> is unchanged by the redesign)
  // the on-page H1 is the owner-approved "Technology That Moves Your Business Forward"; the worldwide message
  // stays in the hero text, the page title and the meta description
  assert.equal(cfg.IT_HERO.h1[0], "Technology That Moves Your Business Forward");
  assert.match(cfg.IT_HERO.sub[0], /worldwide/i);
  assert.match(cfg.IT_HERO.sub[1], /दुनिया भर/);
  assert.match(cfg.IT_DESCRIPTION.en, /worldwide/i);
  assert.match(cfg.IT_DESCRIPTION.hi, /दुनिया भर/);
});

test("JSON-LD covers worldwide service", () => {
  const ld = cfg.buildItJsonLd(false, "https://x/it-services", "https://x");
  const svc = ld.find((b) => b["@type"] === "ProfessionalService");
  assert.equal(svc.areaServed, "Worldwide");
});

test("no fixed prices or INR budget dropdown; budget is free text", () => {
  assert.equal(cfg.IT_BUDGETS, undefined);
  const page = read("src/pages/ITServices.jsx");
  assert.ok(!page.includes("IT_BUDGETS"));
  assert.match(page, /name="budget"[^>]*type="text"|type="text"[^>]*name="budget"/);
});

test("form has a country select and accepts international phone numbers", () => {
  assert.ok(cfg.IT_COUNTRIES.includes("India") && cfg.IT_COUNTRIES.includes("United States") && cfg.IT_COUNTRIES.includes("Other"));
  assert.ok(cfg.IT_COUNTRIES.length >= 190, `full country list, got ${cfg.IT_COUNTRIES.length}`);
  assert.equal(cfg.IT_COUNTRIES.at(-1), "Other");
  assert.equal(new Set(cfg.IT_COUNTRIES).size, cfg.IT_COUNTRIES.length, "no duplicate countries");
  const page = read("src/pages/ITServices.jsx");
  assert.match(page, /name="country"/);
  const m = page.match(/name="mobile"[^>]*pattern="([^"]+)"/);
  assert.ok(m, "mobile pattern present");
  const re = new RegExp(`^(?:${m[1]})$`);
  for (const ok of ["+1 555 123 4567", "+44 20 7946 0958", "+91 9876543210"]) assert.ok(re.test(ok), ok);
  assert.ok(!re.test("9876543210"), "country code (+) required");
  assert.ok(!re.test("abc"));
});

test("WhatsApp note labels the number as India-based, from the config constant", () => {
  assert.equal(cfg.IT_WHATSAPP_NOTE.en, "India-based contact: +91 9711208074");
  assert.equal(cfg.IT_WHATSAPP_NOTE.hi, "भारत-आधारित संपर्क: +91 9711208074");
  for (const n of Object.values(cfg.IT_WHATSAPP_NOTE)) assert.ok(n.includes("+91 9711208074") && cfg.IT_WHATSAPP_NUMBER === "919711208074");
  const page = read("src/pages/ITServices.jsx");
  assert.ok(page.includes("IT_WHATSAPP_NOTE"));
  assert.ok(!page.includes("9711208074"));
  assert.equal(cfg.IT_WHATSAPP_NUMBER, "919711208074");
});

test("phone must contain a plausible number of digits (7-15), not only punctuation", () => {
  for (const ok of ["+1 555 123 4567", "+44 20 7946 0958", "+91 9876543210", "+1 (555) 123-4567", "+1234567"]) assert.equal(cfg.isValidPhone(ok), true, ok);
  // a leading + (country code) is required; spaces-only / punctuation-only / too few or too many digits are rejected
  for (const bad of ["", "abc", "+ - ( )", "     ", "123", "9876543210", "+123456", "+1234567890123456", "+12-34", "+++555 123 4567", "+1 555 abc 4567"]) assert.equal(cfg.isValidPhone(bad), false, bad);
});

test("user text cannot inject extra structured lines into the message", () => {
  const p = cfg.buildEnquiryPayload({
    name: "Ravi\r\nBcc: x", businessName: "T Co\nCountry: Fake", mobile: "+1 555 123 4567", country: "India",
    email: "r@x.in", service: "Business Website Development", budget: "USD 2,000\n\nSubject: Changed", details: "hello",
  });
  assert.ok(!/[\r\n]/.test(p.name), "name has no line breaks");
  const lines = p.message.split("\n");
  assert.equal(lines.filter((l) => l.startsWith("Country:")).length, 1);
  assert.equal(lines.filter((l) => l.startsWith("Budget:")).length, 1);
  assert.equal(lines.filter((l) => l.startsWith("Subject:")).length, 0);
  assert.equal(p.subject, "IT Services Enquiry");
});

test("free-text details may contain label-like lines, but only AFTER the structured header and blank separator", () => {
  const p = cfg.buildEnquiryPayload({
    name: "Ravi", businessName: "T Co", mobile: "+1 555 123 4567", country: "India",
    email: "r@x.in", service: "Business Website Development", budget: "USD 2,000",
    details: "Hello\nCountry: Fake\nSubject: Changed\nBudget: 1",
  });
  const lines = p.message.split("\n");
  const sep = lines.indexOf("");
  assert.ok(sep > 0, "a blank line separates the header from the details");
  const header = lines.slice(0, sep);
  const details = lines.slice(sep + 1);
  // the header is exactly the four structured lines, each appearing once, with the real values
  assert.deepEqual(header.map((l) => l.split(":")[0]), ["Country", "Business", "Service", "Budget"]);
  assert.equal(header[0], "Country: India");
  assert.equal(header[3], "Budget: USD 2,000");
  // the fake labels exist only inside the details part (they cannot come before the header or replace it)
  assert.ok(details.includes("Country: Fake") && details.includes("Subject: Changed"));
  assert.equal(lines.findIndex((l) => l.startsWith("Country:")), 0, "the first Country: line is the real one");
  assert.equal(p.subject, "IT Services Enquiry");
});

test("enquiry attempts carry an optional requestId; it is omitted when there is none", () => {
  const base = { name: "A", businessName: "B", mobile: "+1 555 123 4567", country: "India", email: "a@b.in", service: "SEO", budget: "", details: "d" };
  const id = "5b9f2c1e-8a47-4c3d-9e10-0a1b2c3d4e5f";
  assert.equal(cfg.buildEnquiryPayload(base, id).requestId, id);
  assert.ok(!("requestId" in cfg.buildEnquiryPayload(base)), "no requestId key when none is given");
  assert.ok(!("requestId" in cfg.buildEnquiryPayload(base, null)));
  // a requestId is never part of the visible message text
  assert.ok(!cfg.buildEnquiryPayload(base, id).message.includes(id));
  const made = cfg.newRequestId();
  assert.ok(made === null || /^[0-9a-f-]{36}$/.test(made));
});

test("the IT form keeps one requestId per attempt (kept on failure, renewed after success)", () => {
  const page = read("src/pages/ITServices.jsx");
  assert.match(page, /const requestIdRef = useRef\(newRequestId\(\)\)/);
  assert.match(page, /buildEnquiryPayload\(form, requestIdRef\.current\)/);
  const okBranch = page.slice(page.indexOf("if (res?.success) {"), page.indexOf("} else {", page.indexOf("if (res?.success) {")));
  assert.match(okBranch, /requestIdRef\.current = newRequestId\(\)/, "renewed only inside the success branch");
  const failBranch = page.slice(page.indexOf("} else {", page.indexOf("if (res?.success) {")), page.indexOf("const waUrl"));
  assert.doesNotMatch(failBranch, /newRequestId/, "a failed attempt keeps its id so a retry is not saved twice");
});

test("long fields are capped", () => {
  const p = cfg.buildEnquiryPayload({ name: "n".repeat(500), businessName: "b".repeat(500), mobile: "1".repeat(100), country: "India", email: "r@x.in", service: "s", budget: "x".repeat(500), details: "d".repeat(10000) });
  assert.ok(p.name.length <= 100 && p.mobile.length <= 24);
  assert.ok(p.message.length <= 2400, `message ${p.message.length}`);
});

test("form shows a privacy notice (en + hi) linking to the privacy policy, and is scoped to IT only", () => {
  assert.match(cfg.IT_PRIVACY_NOTE.en, /respond to your enquiry/);
  assert.match(cfg.IT_PRIVACY_NOTE.hi, /पूछताछ/);
  assert.equal(cfg.IT_PRIVACY_POLICY_PATH, "/policies/it-services-privacy-policy");
  const page = read("src/pages/ITServices.jsx");
  assert.ok(page.includes("IT_PRIVACY_NOTE") && page.includes("IT_PRIVACY_POLICY_PATH"));
  assert.ok(page.includes("isValidPhone"));
  // phone validation lives only in the IT config, not in shared form code
  for (const f of ["src/pages/Contact.jsx", "src/services/contactService.js"]) assert.ok(!read(f).includes("isValidPhone"), f);
});

test("'Other' country: the visitor must type the country name, and it reaches the payload", () => {
  const p = cfg.buildEnquiryPayload({ name: "A", businessName: "B", mobile: "+354 555 1234", country: "Other", otherCountry: "Iceland ", email: "a@b.is", service: "s", budget: "", details: "d" });
  assert.equal(p.message.split("\n")[0], "Country: Other - Iceland");
  assert.equal(cfg.isCountryValid("Other", ""), false);
  assert.equal(cfg.isCountryValid("Other", "  "), false);
  assert.equal(cfg.isCountryValid("Other", "Iceland"), true);
  assert.equal(cfg.isCountryValid("India", ""), true);
  assert.equal(cfg.isCountryValid("", ""), false);
  assert.equal(cfg.isCountryValid("Atlantis", ""), false, "must be in the allowed list");
  const page = read("src/pages/ITServices.jsx");
  assert.match(page, /name="otherCountry"/);
  assert.ok(page.includes("isCountryValid"));
});

test("budget over 60 chars never reaches the payload; payload country is the validated value", () => {
  const p = cfg.buildEnquiryPayload({ name: "A", businessName: "B", mobile: "+1 555 123 4567", country: "India", email: "a@b.in", service: "s", budget: "9".repeat(200), details: "d" });
  const budgetLine = p.message.split("\n").find((l) => l.startsWith("Budget:"));
  assert.equal(budgetLine.length, "Budget: ".length + 60);
});

test("shop WhatsApp stays isolated from the IT config", () => {
  const shop = read("src/components/WhatsAppButton.jsx");
  assert.ok(shop.includes("getSiteSettings") && !shop.includes("itServices") && !shop.includes("9711208074"));
  for (const f of ["src/pages/Contact.jsx", "src/services/contactService.js", "src/utils/whatsapp.js"]) assert.ok(!read(f).includes("itServices"), f);
});

test("phone placeholder is short enough for 375px and keeps the required marker", () => {
  const page = read("src/pages/ITServices.jsx");
  const m = page.match(/name="mobile"[^>]*placeholder=\{t\("([^"]+)", "([^"]+)"\)\}/);
  assert.ok(m, "mobile placeholder");
  for (const text of [m[1], m[2]]) {
    assert.ok(text.includes("*"), `required marker in "${text}"`);
    assert.ok([...text].length <= 42, `"${text}" is ${[...text].length} chars (must fit one line at 375px)`);
  }
  assert.ok(m[1].includes("+1 555"), "keeps the example");
});

// ---- Standalone IT Services shell (own layout/theme, like the CS Geetika site) ----
test("IT routes are mounted outside the shop MainLayout, via one hook line", () => {
  const routes = read("src/routes/AppRoutes.jsx");
  assert.match(routes, /import \{ itServicesRoutes \} from "\.\.\/it-services"/);
  const tag = "{itServicesRoutes}";
  assert.ok(routes.includes(tag));
  assert.ok(routes.indexOf(tag) < routes.indexOf("<Route element={<MainLayout />}>"), "mounted before (outside) MainLayout");
  assert.ok(!/path="\/(hi\/)?it-services"/.test(routes), "no it-services route left inside the shop routes");
  const idx = read("src/it-services/index.jsx");
  assert.match(idx, /element=\{<ITLayout \/>\}/);
});

test("IT layout does not use any shop chrome or shop data", () => {
  const layout = read("src/it-services/ITLayout.jsx");
  for (const banned of ["components/Header", "components/Footer", "MegaMenu", "MobileMenu", "Navbar", "CouponBanner", "DeliveryOfferBanner", "WhatsAppButton", "BottomNav", "settingsService", "CartContext", "AuthContext", "WelcomeBenefitsPopup"]) {
    assert.ok(!layout.includes(banned), `ITLayout must not reference ${banned}`);
  }
});

test("IT theme is scoped under .it-site and imported only by the IT layout", () => {
  const css = read("src/it-services/it-theme.css");
  for (const hex of ["#10243A", "#0D9488", "#F4F7FA", "#FFFFFF"]) assert.ok(css.toUpperCase().includes(hex), hex);
  const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((b) => b.split("{")[0].trim()).filter((sel) => sel && !sel.startsWith("@"));
  // The two page-level selectors only match while the IT site is on screen (they keep the sticky header sticky).
  const PAGE_LEVEL = ["html:has(.it-site)", "body:has(.it-site)"];
  for (const sel of selectors) for (const part of sel.split(",")) assert.ok(part.trim().startsWith(".it-site") || PAGE_LEVEL.includes(part.trim()), `selector not scoped: ${part.trim()}`);
  assert.ok(read("src/it-services/ITLayout.jsx").includes("it-theme.css"));
  for (const f of ["src/App.jsx", "src/main.jsx", "src/index.css", "src/layouts/MainLayout.jsx"]) assert.ok(!read(f).includes("it-theme"), `${f} must not import the IT theme`);
});

test("shop floating widgets are hidden on IT pages", () => {
  const app = read("src/App.jsx");
  assert.match(app, /isItServicesPage/);
  for (const w of ["BackToTopButton", "WhatsAppButton", "CompareBar"]) {
    const line = app.split("\n").find((l) => l.includes(`<${w} />`));
    assert.ok(line && line.includes("!isItServicesPage"), `${w} must be hidden on IT pages`);
  }
  // IT Services has its own visit log (it-visit-tracker.test.mjs); the shop PageVisit tracker is off on IT pages.
  assert.ok(app.split("\n").find((l) => l.includes("<VisitTracker />") && l.includes("!isItServicesPage")), "shop tracker is off on IT pages");
});

test("IT has its own standalone privacy policy: form note and footer both use it, never the shop policy", () => {
  const SHOP = "/policies/privacy-policy";
  const OWN = "/policies/it-services-privacy-policy";
  assert.equal(cfg.IT_PRIVACY_POLICY_PATH, OWN);
  const page = read("src/pages/ITServices.jsx");
  const layout = read("src/it-services/ITLayout.jsx");
  // form privacy note link and footer link both come from the same constant
  assert.match(page, /to=\{IT_PRIVACY_POLICY_PATH\}/);
  assert.match(layout, /to=\{IT_PRIVACY_POLICY_PATH\}/);
  assert.match(layout, /import \{ IT_PRIVACY_POLICY_PATH \} from "\.\.\/config\/itServices"/);
  // the shop policy path is not hard-coded anywhere in the IT files
  for (const f of ["src/config/itServices.js", "src/it-services/ITLayout.jsx", "src/pages/ITServices.jsx"]) {
    assert.ok(!read(f).includes(SHOP + '"') && !read(f).includes(SHOP + "'") && !read(f).includes(SHOP + "`"), `${f} must not link to the shop privacy policy`);
  }
  // the new slug is a single path segment under /policies (served by the generic /policies/:slug route)
  assert.match(OWN, /^\/policies\/[a-z0-9-]+$/);
});

test("IT header: brand, anchors, language toggle, get-a-quote; footer: store link, privacy", () => {
  const layout = read("src/it-services/ITLayout.jsx");
  assert.ok(layout.includes("Mittal Collections") && layout.includes("IT Services"));
  for (const id of ["services-h", "process-h", "faq-h", "enquiry"]) assert.ok(layout.includes(`id: "${id}"`), id);
  assert.ok(layout.includes("setLanguage"), "EN/hi toggle");
  assert.ok(layout.includes("IT_PRIVACY_POLICY_PATH"), "footer uses the IT privacy path constant");
  assert.match(layout, /to=\{isHindi \? "\/hi" : "\/"\}/);
  assert.ok(!layout.includes("9711208074"), "WhatsApp number stays in the config only");
});

// ---- Review round 1 (accessibility) ----
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// ---- Redesign: new sections, cross-links, technology list ----

const DEVANAGARI = /[\u0900-\u097F]/;
const pairsOf = () => [
  cfg.IT_ABOUT.lead, cfg.IT_ABOUT.body, ...cfg.IT_TRUST, cfg.IT_TECH_INTRO, cfg.IT_OTHER_INTRO, cfg.IT_CTA.text,
  cfg.IT_HEADINGS.about, cfg.IT_HEADINGS.tech, cfg.IT_HEADINGS.others, cfg.IT_HEADINGS.cta,
  ...cfg.IT_TECH.map((g) => g.title),
  ...cfg.IT_OTHER_SERVICES.flatMap((o) => [o.title, o.desc, o.cta]),
];

test("every new string has an English and a Hindi version (Hindi really is Devanagari)", () => {
  for (const [en, hi] of pairsOf()) {
    assert.ok(typeof en === "string" && en.trim().length > 2, `English: ${en}`);
    // brand names (Mittal Collections, IT Services) are the same in Hindi; everything else must be Devanagari
    assert.ok(DEVANAGARI.test(hi) || hi === en, `Hindi: ${hi}`);
  }
});

test("page sections come in the planned order and the enquiry form stays last", () => {
  const page = read("src/pages/ITServices.jsx");
  const order = ["services-h", "about-h", "tech-h", "why-h", "process-h", "work-h", "others-h", "faq-h", "cta-h", "enq-h"]
    .map((id) => [id, page.indexOf(`id="${id}"`)]);
  for (const [id, at] of order) assert.ok(at > 0, `${id} exists`);
  const planned = ["about-h", "services-h", "tech-h", "why-h", "process-h", "work-h", "others-h", "faq-h", "cta-h", "enq-h"];
  const positions = planned.map((id) => page.indexOf(`id="${id}"`));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, "sections are in the planned order");
  assert.equal((page.match(/<h1\b/g) || []).length, 1, "still exactly one h1");
  assert.ok(page.includes("onSubmit={onSubmit}") && page.includes("buildEnquiryPayload(form, requestIdRef.current)"), "enquiry form and requestId untouched");
});

test("technology list is exactly the confirmed set; no certifications, partnerships or client claims", () => {
  const items = cfg.IT_TECH.flatMap((g) => g.items).sort();
  assert.deepEqual(items, ["ASP.NET Web API", "C#", "Git / GitHub", "JavaScript", "MongoDB", "Node.js / Express", ".NET / ASP.NET Core", "PostgreSQL", "REST APIs", "React", "SQL Server"].sort());
  const copy = JSON.stringify([cfg.IT_TECH, cfg.IT_TECH_INTRO, cfg.IT_ABOUT, cfg.IT_TRUST, cfg.IT_CTA]);
  assert.doesNotMatch(copy, /certif|partner|award|ISO\b|enterprise|Fortune|clients? (include|such as)|trusted by|#1|best in/i);
});

test("the four offerings point to real, existing routes (English and Hindi)", () => {
  const acc = read("src/accounting-services/index.jsx");
  const csPath = read("src/cs-geetika/content.js").match(/export const BASE_PATH = "([^"]+)"/)[1];
  const it = read("src/it-services/index.jsx");
  const routes = read("src/routes/AppRoutes.jsx");
  const real = new Set([csPath, ...[...acc.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]), ...[...it.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1])]);
  assert.match(routes, /<Route path="\/" element=\{<Home/, "the shop home route exists at /");
  real.add("/");
  for (const p of ["/accounting-services", "/hi/accounting-services", "/cs-geetika-mittal", "/it-services", "/hi/it-services"]) assert.ok(real.has(p), `${p} is a real route`);
  assert.deepEqual(cfg.IT_OTHER_SERVICES.map((o) => o.key), ["shop", "it", "accounting", "cs"], "four offerings, in this order");
  for (const o of cfg.IT_OTHER_SERVICES) for (const path of o.path) assert.ok(real.has(path), `${path} is a real route`);
  const byKey = Object.fromEntries(cfg.IT_OTHER_SERVICES.map((o) => [o.key, o]));
  assert.deepEqual(byKey.accounting.path, ["/accounting-services", "/hi/accounting-services"]);
  assert.deepEqual(byKey.cs.path, ["/cs-geetika-mittal", "/cs-geetika-mittal"], "CS site has no Hindi version");
  assert.deepEqual(byKey.shop.path, ["/", "/"]);
  assert.deepEqual(byKey.it.path, ["/it-services", "/hi/it-services"]);
});

test("this page's own card is marked current with a CTA to the form; the shop is a home-furnishing shop with its full external URL", () => {
  const byKey = Object.fromEntries(cfg.IT_OTHER_SERVICES.map((o) => [o.key, o]));
  assert.equal(byKey.it.current, true);
  assert.equal(cfg.IT_OTHER_SERVICES.filter((o) => o.current).length, 1);
  assert.equal(byKey.it.href, "#enquiry");
  assert.equal(byKey.it.cta[0], "Discuss Your Project");
  assert.match(byKey.it.badge[0], /You are here/);
  const page = read("src/pages/ITServices.jsx");
  // the card says "You are here" in visible text; aria-current is for navigation items, not for a whole card
  assert.doesNotMatch(page, /aria-current/);
  assert.match(page, /pick\(\.\.\.o\.badge\)/);
  assert.match(page, /if \(o\.current\)/);
  assert.equal(byKey.shop.url, "https://www.mittalcollections.com/");
  assert.equal(byKey.shop.cta[0], "Explore Home Collection");
  const shop = JSON.stringify([byKey.shop.desc, byKey.shop.cta]);
  for (const word of ["bedsheets", "comforters", "curtains", "towels", "table runners", "mattress covers"]) assert.match(shop, new RegExp(word, "i"), word);
  assert.doesNotMatch(shop, /IT |software|consult|professional|accounting/i, "the shop is presented as home furnishing, not as an IT or professional service");
  assert.equal(byKey.accounting.cta[0], "Explore Accounting Services");
  // heading and subtitle as specified by the owner
  assert.equal(cfg.IT_HEADINGS.others[0], "Explore Mittal Collections");
  assert.match(cfg.IT_HEADINGS.others[1], /Mittal Collections/);
  // not "Services" (clashes with "Our Services" on this page and would label the shop and the CS profile as services) and not "Group"
  assert.doesNotMatch(cfg.IT_HEADINGS.others[0], /Services|Group/);
  assert.equal(cfg.IT_OTHER_INTRO[0], "Explore our different business offerings across home furnishing, technology and professional services.");
  // 4 cards wide, 2 on tablet, 1 on mobile
  assert.match(page, /grid gap-5 sm:grid-cols-2 lg:grid-cols-4/);
  // the four offerings stay separate: no merged enquiry forms or shared data
  assert.doesNotMatch(JSON.stringify(cfg.IT_OTHER_SERVICES.map((o) => [o.title, o.desc, o.cta])), /enquiry|\bform\b|privacy|policy/i);
});

test("the CS Geetika Mittal card stays a PROFILE (owner/ICSI decision): no services or practice wording", () => {
  const cs = cfg.IT_OTHER_SERVICES.find((o) => o.key === "cs");
  const text = JSON.stringify([cs.title, cs.desc, cs.cta]);
  assert.doesNotMatch(text, /service|practi[cs]|firm|consult|advis|सेवा|प्रैक्टिस|सलाह/i);
  assert.equal(cs.cta[0], "Visit Website");
  assert.match(cs.desc[0], /individual professional profile/i);
  // the module is not coupled to the other sites: links only, no imports from them
  assert.doesNotMatch(read("src/config/itServices.js"), /from "\.\/(accountingServices|\.\.\/cs-geetika)/);
  assert.doesNotMatch(read("src/pages/ITServices.jsx"), /accounting-services\/|cs-geetika\//);
});

test("the redesign keeps the IT privacy link, the shop privacy path stays out, and the page uses no external images", () => {
  const page = read("src/pages/ITServices.jsx");
  assert.match(page, /to=\{IT_PRIVACY_POLICY_PATH\}/);
  assert.ok(!page.includes("/policies/privacy-policy"));
  assert.doesNotMatch(page, /<img\b|background-image|[^A-Za-z]url\(/, "hero and cards use no images (LCP stays the heading)");
  const css = read("src/it-services/it-theme.css");
  assert.doesNotMatch(css, /url\(/i);
  assert.match(css, /prefers-reduced-motion: no-preference/, "hover motion only when the visitor has not asked for reduced motion");
});

test("new theme classes stay scoped under .it-site", () => {
  const css = read("src/it-services/it-theme.css");
  for (const cls of [".it-hero", ".it-chip", ".it-card", ".it-icon", ".it-tech-pill", ".it-cta-band", ".it-link-cta"]) {
    assert.ok(css.includes(`.it-site ${cls}`), `${cls} is scoped`);
  }
});

for (const [path, lang, hi] of [["/it-services", "en", false], ["/hi/it-services", "hi", true]]) {
  test(`bot HTML for ${path} also carries the new sections (about, technology, other services, CTA)`, async () => {
    const { body } = await botHtml(path);
    const i = hi ? 1 : 0;
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const has = (t) => body.includes(esc(t)) || body.includes(t);
    for (const t of [cfg.IT_HEADINGS.about[i], cfg.IT_HEADINGS.tech[i], cfg.IT_HEADINGS.others[i], cfg.IT_HEADINGS.cta[i], cfg.IT_ABOUT.lead[i], cfg.IT_TECH_INTRO[i], cfg.IT_CTA.text[i]]) assert.ok(has(t), t);
    for (const g of cfg.IT_TECH) { assert.ok(has(g.title[i]), g.title[i]); for (const item of g.items) assert.ok(has(item), item); }
    for (const o of cfg.IT_OTHER_SERVICES) {
      assert.ok(has(o.title[i]), o.title[i]);
      const renderSite = read("api/render.js").match(/const SITE_URL = "([^"]+)"/)[1];
      const link = `href="${renderSite}${o.path[i]}"`;
      if (o.current) assert.ok(!body.includes(`<h3><a ${link}`), "the page's own card is not a link");
      else assert.ok(body.includes(link), `bot link to ${o.path[i]}`);
    }
    assert.equal((body.match(/<h1>/g) || []).length, 1);
    for (const m of cfg.IT_MORE_SERVICES) assert.ok(has(m.title[i]) && has(m.desc[i]), m.title[i]);
    assert.ok(body.includes('href="https://www.mittalcollections.com/"'), "shop link uses the full external URL");
    assert.ok(has(cfg.IT_OTHER_INTRO[i]), "group subtitle");
  });
}

test("hero: owner-specified CTAs, a decorative CSS-only illustration, and the enquiry form is reachable", () => {
  const page = read("src/pages/ITServices.jsx");
  assert.match(page, /Discuss Your Project/);
  assert.match(page, /Explore Our Services/);
  assert.match(page, /href="#services-h"/);
  assert.match(page, /href="#enquiry"/);
  const art = page.slice(page.indexOf("it-hero-art"), page.indexOf("it-hero-art") + 200);
  assert.match(art, /hidden md:block/, "illustration only on wider screens");
  assert.match(page.slice(page.indexOf("it-hero-art") - 120, page.indexOf("it-hero-art") + 80), /aria-hidden="true"/, "illustration is hidden from assistive tech");
  assert.equal((page.match(/<h1\b/g) || []).length, 1);
});

test("six-plus services: the four existing cards stay, four compact capability cards are added", () => {
  assert.deepEqual(cfg.IT_SERVICES.map((s) => s.key), ["website", "ecommerce", "seo", "software"], "existing detailed cards untouched");
  assert.deepEqual(cfg.IT_MORE_SERVICES.map((m) => m.key), ["webapp", "api", "database", "support"]);
  const titles = cfg.IT_MORE_SERVICES.map((m) => m.title[0]);
  assert.deepEqual(titles, ["Web Application Development", "API Development & Integration", "Database Solutions", "Application Support & Maintenance"]);
  // support is described as agreed per project, never as a guarantee
  assert.match(cfg.IT_MORE_SERVICES[3].desc[0], /agreed separately for each project/);
  assert.doesNotMatch(JSON.stringify(cfg.IT_MORE_SERVICES), /24\/7|guarantee|unlimited|lifetime|SLA/i);
});

test("development approach has the five requested steps; Why Choose Us has no unsupported claims", () => {
  assert.deepEqual(cfg.IT_STEPS.map((s) => s[0]), ["Understand Requirements", "Plan the Solution", "Design & Develop", "Test & Review", "Deploy & Support"]);
  assert.equal(cfg.IT_HEADINGS.process[0], "Our Development Approach");
  assert.equal(cfg.IT_WHY.length, 5);
  assert.doesNotMatch(JSON.stringify([cfg.IT_WHY, cfg.IT_STEPS, cfg.IT_ABOUT, cfg.IT_FAQS]), /No\.? ?1|100%|guarantee(d)? (success|results|ranking)|best in|testimonial|trusted by|since 20\d\d|\d+\+ (clients|projects)/i);
});

test("the technology FAQ names only the confirmed technologies", () => {
  const faq = cfg.IT_FAQS.find((f) => f[0] === "Which technologies do you work with?");
  assert.ok(faq, "FAQ exists");
  for (const name of ["C#", ".NET", "ASP.NET Core", "SQL Server", "PostgreSQL", "MongoDB", "React", "JavaScript", "Node.js"]) assert.ok(faq[2].includes(name), name);
  assert.match(faq[3], /[\u0900-\u097F]/);
  assert.equal(new Set(cfg.IT_FAQS.map((f) => f[0])).size, cfg.IT_FAQS.length, "no duplicate FAQ questions");
});

test("the FAQPage structured data is built from ALL FAQs (English and Hindi)", () => {
  for (const hi of [false, true]) {
    const ld = cfg.buildItJsonLd(hi, "https://www.mittalcollections.com/it-services", "https://www.mittalcollections.com");
    const nodes = Array.isArray(ld) ? ld : (ld["@graph"] || [ld]);
    const faq = nodes.find((n) => n["@type"] === "FAQPage");
    assert.equal(faq.mainEntity.length, cfg.IT_FAQS.length, `FAQPage has every FAQ (${hi ? "hi" : "en"})`);
    assert.equal(nodes.filter((n) => n["@type"] === "FAQPage").length, 1, "one FAQPage only");
  }
});

test("claims stay modest: no 'we know what businesses need', no 'reliable' promise, no own-store-as-proof", () => {
  const copy = JSON.stringify([cfg.IT_ABOUT, cfg.IT_WHY[4], cfg.IT_TRUST]);
  assert.doesNotMatch(copy, /we know what|so we know|reliab|scalab|so your system/i);
  assert.match(cfg.IT_ABOUT.body[0], /practical technology solutions/i);
  assert.equal(cfg.IT_WHY[4][0], "Clear structure, tested work");
});

test("the shop card tells worldwide visitors where it delivers, as the live shipping policy says", () => {
  const shop = cfg.IT_OTHER_SERVICES.find((o) => o.key === "shop");
  assert.match(shop.desc[0], /Online delivery is currently available to eligible PIN codes in Uttar Pradesh\./);
  assert.match(shop.desc[1], /उत्तर प्रदेश/);
});

test("keyboard focus is visible on every IT link and button (teal outline on the scoped theme)", () => {
  const css = read("src/it-services/it-theme.css");
  assert.match(css, /\.it-site a:focus-visible,\s*\.it-site button:focus-visible\s*\{[^}]*outline: 2px solid var\(--it-teal\)/);
  const page = read("src/pages/ITServices.jsx");
  assert.doesNotMatch(page, /outline-none|focus:outline-0|outline-0/, "no focus ring is switched off in the page");
});

test("final call-to-action uses the requested headline and text", () => {
  assert.equal(cfg.IT_HEADINGS.cta[0], "Have a Project in Mind?");
  assert.equal(cfg.IT_CTA.text[0], "Let's discuss your requirements and explore the right technology solution.");
  assert.match(read("src/pages/ITServices.jsx"), /Send an Enquiry/);
});

test("filled teal controls meet WCAG AA (4.5:1) for their text", () => {
  const css = read("src/it-services/it-theme.css");
  const vars = Object.fromEntries([...css.matchAll(/--(it-[a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
  const resolve = (v) => (v.startsWith("var(") ? vars[v.slice(6, -1)] : v.toUpperCase() === "WHITE" ? "#FFFFFF" : v);
  const block = (sel) => css.split("}").map((b) => b.split("{")).find(([h]) => h.trim() === sel)?.[1] ?? "";
  for (const sel of [".it-site .it-quote-btn", '.it-site .it-lang button[aria-pressed="true"]']) {
    const body = block(sel);
    const bg = resolve(body.match(/background:\s*([^;]+);/)[1].trim());
    const fg = resolve(body.match(/(?:^|[\s;])color:\s*([^;]+);/)[1].trim());
    assert.ok(contrast(bg, fg) >= 4.5, `${sel}: ${fg} on ${bg} = ${contrast(bg, fg).toFixed(2)}`);
  }
  const page = read("src/pages/ITServices.jsx");
  assert.ok(!/bg-\[var\(--it-teal\)\][^"]*text-\[var\(--it-navy\)\]/.test(page), "page CTA must not be navy-on-teal");
  assert.ok(contrast("#0F766E", "#FFFFFF") >= 4.5 && contrast("#0F766E", "#F4F7FA") >= 4.5);
});

test("skip link, visible mobile quote CTA", () => {
  const layout = read("src/it-services/ITLayout.jsx");
  assert.match(layout, /href="#it-main"/);
  assert.match(layout, /<main id="it-main"/);
  const quotes = layout.split("\n").filter((l) => l.includes('sectionUrl("enquiry")') && l.includes("it-quote-btn"));
  assert.equal(quotes.length, 2, "white row from sm up, navy row on phones");
  assert.match(quotes[0], /hidden sm:inline-block/);
  assert.match(quotes[1], /sm:hidden/, "quote CTA must stay visible on mobile, outside the menu");
  assert.ok(layout.indexOf(quotes[1]) < layout.indexOf('id="it-mobile-menu"'));
});

test("enquiry and section anchors clear the sticky header", () => {
  const page = read("src/pages/ITServices.jsx");
  // two-row header, about 130px on desktop
  assert.match(page, /id="enquiry"[^>]*scroll-mt-32/);
  for (const id of ["services-h", "tech-h", "process-h", "work-h", "faq-h"]) assert.match(page, new RegExp(`id="${id}" className="scroll-mt-36`));
});

test("shop-widget regex is exact (no accidental matches)", () => {
  const app = read("src/App.jsx");
  const src = app.match(/const isItServicesPage = (\/.*\/)\.test\(pathname\)/)[1];
  const re = new RegExp(src.slice(1, -1));
  for (const ok of ["/it-services", "/it-services/", "/hi/it-services", "/hi/it-services/"]) assert.ok(re.test(ok), ok);
  for (const no of ["/it-services-extra", "/it-services/x", "/hi/it-servicesx", "/xit-services", "/", "/about"]) assert.ok(!re.test(no), no);
});

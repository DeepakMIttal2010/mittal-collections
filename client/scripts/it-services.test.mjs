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
  const routes = read("src/routes/AppRoutes.jsx");
  assert.match(routes, /path="\/it-services"/);
  assert.match(routes, /path="\/hi\/it-services"/);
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
  assert.equal(cfg.IT_HERO.h1[0], "Technology Solutions for Businesses Worldwide");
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

test("long fields are capped", () => {
  const p = cfg.buildEnquiryPayload({ name: "n".repeat(500), businessName: "b".repeat(500), mobile: "1".repeat(100), country: "India", email: "r@x.in", service: "s", budget: "x".repeat(500), details: "d".repeat(10000) });
  assert.ok(p.name.length <= 100 && p.mobile.length <= 24);
  assert.ok(p.message.length <= 2400, `message ${p.message.length}`);
});

test("form shows a privacy notice (en + hi) linking to the privacy policy, and is scoped to IT only", () => {
  assert.match(cfg.IT_PRIVACY_NOTE.en, /respond to your enquiry/);
  assert.match(cfg.IT_PRIVACY_NOTE.hi, /पूछताछ/);
  assert.equal(cfg.IT_PRIVACY_POLICY_PATH, "/policies/privacy-policy");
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

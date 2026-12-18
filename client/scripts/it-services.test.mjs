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
    name: "Ravi", businessName: "Ravi Traders", mobile: "9876543210",
    email: "r@x.in", service: "E-commerce Website", budget: "50k-1L", details: "Need a store",
  });
  assert.deepEqual(Object.keys(p).sort(), ["email", "message", "mobile", "name", "subject"]);
  assert.equal(p.subject, "IT Services Enquiry");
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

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
  const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((b) => b.split("{")[0].trim()).filter(Boolean);
  for (const sel of selectors) for (const part of sel.split(",")) assert.ok(part.trim().startsWith(".it-site"), `selector not scoped: ${part.trim()}`);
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
  assert.ok(app.split("\n").find((l) => l.includes("<VisitTracker />") && !l.includes("isItServicesPage")), "visit tracking stays on");
});

test("IT header: brand, anchors, language toggle, get-a-quote; footer: store link, privacy", () => {
  const layout = read("src/it-services/ITLayout.jsx");
  assert.ok(layout.includes("Mittal Collections") && layout.includes("IT Services"));
  for (const anchor of ["#services-h", "#process-h", "#faq-h", "#enquiry"]) assert.ok(layout.includes(anchor), anchor);
  assert.ok(layout.includes("setLanguage"), "EN/hi toggle");
  assert.ok(layout.includes("/policies/privacy-policy"));
  assert.match(layout, /to=\{isHindi \? "\/hi" : "\/"\}/);
  assert.ok(!layout.includes("9711208074"), "WhatsApp number stays in the config only");
});

// ---- Review round 1 (accessibility) ----
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test("filled teal controls meet WCAG AA (4.5:1) for their text", () => {
  const css = read("src/it-services/it-theme.css");
  const vars = Object.fromEntries([...css.matchAll(/--(it-[a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
  const resolve = (v) => (v.startsWith("var(") ? vars[v.slice(6, -1)] : v.toUpperCase() === "WHITE" ? "#FFFFFF" : v);
  const block = (sel) => css.split("}").map((b) => b.split("{")).find(([h]) => h.trim() === sel)?.[1] ?? "";
  for (const sel of [".it-site .it-mark", ".it-site .it-quote-btn", '.it-site .it-lang button[aria-pressed="true"]']) {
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
  const quote = layout.split("\n").find((l) => l.includes('href="#enquiry"') && l.includes("it-quote-btn"));
  assert.ok(quote, "header quote link");
  assert.ok(!/\bhidden\b/.test(quote), "quote CTA must stay visible on mobile");
});

test("enquiry and section anchors clear the sticky header", () => {
  const page = read("src/pages/ITServices.jsx");
  assert.match(page, /id="enquiry"[^>]*scroll-mt-2\d|scroll-mt-2\d[^>]*id="enquiry"/);
  for (const id of ["services-h", "process-h", "faq-h"]) assert.match(page, new RegExp(`id="${id}" className="scroll-mt-24`));
});

test("shop-widget regex is exact (no accidental matches)", () => {
  const app = read("src/App.jsx");
  const src = app.match(/const isItServicesPage = (\/.*\/)\.test\(pathname\)/)[1];
  const re = new RegExp(src.slice(1, -1));
  for (const ok of ["/it-services", "/it-services/", "/hi/it-services", "/hi/it-services/"]) assert.ok(re.test(ok), ok);
  for (const no of ["/it-services-extra", "/it-services/x", "/hi/it-servicesx", "/xit-services", "/", "/about"]) assert.ok(!re.test(no), no);
});

// Standalone Accounting Services shell (own layout + theme, outside the shop MainLayout), same pattern as
// IT Services (src/it-services). Run:  node --test scripts/accounting-layout.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { AC_PRIVACY_PATH, SITE_PRIVACY_POLICY_PATH } from "../src/config/acPaths.js";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const LAYOUT = "src/accounting-services/AccountingLayout.jsx";
const THEME = "src/accounting-services/acc-theme.css";
const INDEX = "src/accounting-services/index.jsx";
const PAGE = "src/pages/AccountingServices.jsx";

test("the standalone site exists: layout, route hook and theme files", () => {
  for (const f of [LAYOUT, THEME, INDEX]) assert.ok(fs.existsSync(new URL(`../${f}`, import.meta.url)), f);
});

test("Accounting routes are mounted outside the shop MainLayout, via one hook line next to IT's", () => {
  const routes = read("src/routes/AppRoutes.jsx");
  assert.match(routes, /import \{ accountingServicesRoutes \} from "\.\.\/accounting-services"/);
  const tag = "{accountingServicesRoutes}";
  assert.equal(routes.split(tag).length - 1, 1, "mounted exactly once");
  assert.ok(routes.indexOf(tag) < routes.indexOf("<Route element={<MainLayout />}>"), "mounted before (outside) MainLayout");
  assert.ok(routes.indexOf("{itServicesRoutes}") < routes.indexOf(tag), "IT hook is left exactly where it was");
  assert.ok(!/path="\/(hi\/)?accounting-services"/.test(routes), "no accounting route left inside the shop routes");
  assert.ok(!/pages\/AccountingServices/.test(routes), "page is no longer imported by the shop routes");
  const idx = read(INDEX);
  assert.match(idx, /element=\{<AccountingLayout \/>\}/);
  assert.match(idx, /path="\/accounting-services"/);
  assert.match(idx, /path="\/hi\/accounting-services"/);
  assert.match(idx, /export const accountingServicesRoutes/);
});

test("layout does not use any shop chrome or shop data", () => {
  const layout = read(LAYOUT);
  for (const banned of ["components/Header", "components/Footer", "MegaMenu", "MobileMenu", "Navbar", "CouponBanner", "DeliveryOfferBanner", "WhatsAppButton", "BottomNav", "settingsService", "CartContext", "AuthContext", "WelcomeBenefitsPopup"]) {
    assert.ok(!layout.includes(banned), `AccountingLayout must not reference ${banned}`);
  }
});

test("theme is scoped under .acc-site, uses the approved palette, and is imported only by the layout", () => {
  const css = read(THEME);
  for (const hex of ["#10243A", "#0D9488", "#F4F7FA", "#FFFFFF"]) assert.ok(css.toUpperCase().includes(hex), hex);
  const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((b) => b.split("{")[0].trim()).filter(Boolean);
  assert.ok(selectors.length > 5);
  for (const sel of selectors) for (const part of sel.split(",")) assert.ok(/^(\.acc-site|(html|body):has\(\.acc-site\)$)/.test(part.trim()), `selector not scoped: ${part.trim()}`);
  assert.ok(read(LAYOUT).includes("acc-theme.css"));
  for (const f of ["src/App.jsx", "src/main.jsx", "src/index.css", "src/layouts/MainLayout.jsx", "src/it-services/ITLayout.jsx", "src/it-services/index.jsx"]) {
    assert.ok(!read(f).includes("acc-theme"), `${f} must not import the accounting theme`);
  }
  assert.ok(!css.includes("@import") && !css.includes("url("), "system fonts only, no external requests");
});

test("header: brand, three anchors, EN/HI toggle, consultation CTA; footer: privacy, store link, not-a-CA-firm line (EN + HI)", () => {
  const layout = read(LAYOUT);
  assert.ok(layout.includes("Mittal Collections") && layout.includes("Accounting Services"));
  for (const anchor of ["ac-services-h", "ac-process-h", "ac-faq-h", "enquiry"]) assert.ok(layout.includes(`href={section("${anchor}")}`), anchor);
  assert.ok(layout.includes("setLanguage"), "EN/hi toggle");
  assert.ok(layout.includes("<Link to={AC_PRIVACY_PATH} "));
  assert.match(layout, /to=\{isHindi \? "\/hi" : "\/"\}/);
  assert.match(layout, /Not a CA firm/);
  assert.match(layout, /CA फ़र्म नहीं/);
  assert.ok(!layout.includes("9711208074"), "WhatsApp number stays in the config only");
  assert.ok(!/free (meeting|visit)|travel|₹|\bRs\b/i.test(layout), "no promise or price in the shell");
});

test("header button is a plain enquiry link: no 'free consultation' commitment anywhere in the shell (owner/reviewer 2026-12-19)", () => {
  const layout = read(LAYOUT);
  assert.ok(layout.includes('t("Send Enquiry", "पूछताछ भेजें")'), "exact approved EN + HI button text");
  const header = layout.slice(layout.indexOf("<header"), layout.indexOf("</header>"));
  assert.ok(!/free/i.test(header) && !/फ्री/.test(header), "header has no 'free'");
  assert.ok(!/free consultation|फ्री कंसल्टेशन/i.test(layout), "no free-consultation wording in the layout at all");
  const cta = header.split("\n").find((l) => l.includes('href={section("enquiry")}'));
  assert.ok(cta && cta.includes("acc-cta-btn"), "still the #enquiry anchor with the CTA class");
});

test("brand row: the shop's exact wordmark on one line, tagline hidden on mobile, no decorative MC mark", () => {
  const layout = read(LAYOUT);
  const WORDMARK = "text-base sm:text-2xl font-bold sm:tracking-wide text-slate-800 whitespace-nowrap";
  assert.ok(layout.includes(`${WORDMARK}">`) || layout.includes(`block ${WORDMARK}`), "same wordmark classes as the shop header");
  assert.ok(layout.includes('MITTAL <span className="text-amber-700">COLLECTIONS</span>'), "MITTAL slate-800 + COLLECTIONS amber-700");
  assert.ok(!layout.includes("acc-mark"), "the MC square mark is gone");
  const tagline = layout.split("\n").find((l) => l.includes("italic") && l.includes("text-amber-800"));
  assert.ok(tagline && /\bhidden sm:block\b/.test(tagline), "tagline is hidden below sm, like the shop header");
  assert.ok(!/opacity|\/70|text-\[(9|10)px\]/.test(tagline), "tagline is solid amber-800 and not tiny (AA contrast)");
});

test("header is two-tier: white brand row (wordmark, tagline, EN/HI) + navy service row (service name and its own links)", () => {
  const layout = read(LAYOUT);
  const header = layout.slice(layout.indexOf("<header"), layout.indexOf("</header>"));
  assert.ok(header.indexOf("bg-white") > -1 && header.indexOf("bg-[var(--acc-navy)]") > header.indexOf("bg-white"), "white row first, navy row second");
  assert.ok(header.includes('t("Clarity in Accounts. Confidence in Business.", "खातों में स्पष्टता। बिज़नेस में भरोसा।")'), "approved EN + HI tagline");
  assert.ok(header.includes('t("Accounting Services", "अकाउंटिंग सर्विसेज़")') && header.includes("acc-service-label"), "service name is a real label in the nav row");
  const nav = header.slice(header.indexOf("<nav"), header.indexOf("</nav>"));
  assert.match(nav, /overflow-x-auto/, "only the nav bar may scroll sideways");
  assert.equal((nav.match(/className="acc-navlink/g) || []).length, 3, "exactly the three service links");
  for (const anchor of ["ac-services-h", "ac-process-h", "ac-faq-h"]) assert.ok(nav.includes(`href={section("${anchor}")}`), anchor);
  assert.ok(!/(?<!aria-)\bhidden\b/.test(nav), "nav row is visible on mobile too");
  // the shop header is the reference: same wordmark markup, and it is not shared as a component
  const shop = read("src/components/Header/Header.jsx");
  assert.ok(shop.includes('MITTAL <span className="text-amber-700">COLLECTIONS</span>'), "reference wordmark in the shop header");
  assert.ok(!/BrandWordmark/.test(layout), "no shared BrandWordmark component");
  assert.ok(!fs.existsSync(new URL("../src/components/BrandWordmark.jsx", import.meta.url)));
});

test("header CTA: hidden on mobile by design (hero and form keep Send Enquiry); EN/HI toggle stays on every size", () => {
  const layout = read(LAYOUT);
  const header = layout.slice(layout.indexOf("<header"), layout.indexOf("</header>"));
  const cta = header.split("\n").find((l) => l.includes('href={section("enquiry")}'));
  assert.ok(cta && /\bhidden sm:inline-block\b/.test(cta), "header CTA only from sm up");
  const lang = header.slice(header.indexOf('aria-label="Language"'), header.indexOf('href={section("enquiry")}'));
  assert.ok(!/(?<!aria-)\bhidden\b/.test(lang), "language toggle is never hidden");
  const page = read(PAGE);
  assert.ok((page.match(/href="#enquiry"/g) || []).length >= 1, "hero Send Enquiry link");
  assert.ok(page.includes('type="submit"') && page.includes('t("Send Enquiry", "पूछताछ भेजें")'), "form Send Enquiry button");
});

test("skip link; the header really sticks (the shop's overflow rule is neutralised only on this site)", () => {
  const layout = read(LAYOUT);
  assert.match(read(THEME), /html:has\(\.acc-site\),\nbody:has\(\.acc-site\) \{\n  overflow-x: clip;/);
  assert.match(layout, /href="#acc-main"/);
  assert.match(layout, /<main id="acc-main"/);
  assert.match(layout, /sticky top-0/);
});

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test("filled teal controls meet WCAG AA (4.5:1) for their text", () => {
  const css = read(THEME);
  const vars = Object.fromEntries([...css.matchAll(/--(acc-[a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
  const resolve = (v) => (v.startsWith("var(") ? vars[v.slice(6, -1)] : v.toUpperCase() === "WHITE" ? "#FFFFFF" : v);
  const block = (sel) => css.split("}").map((b) => b.split("{")).find(([h]) => h.trim() === sel)?.[1] ?? "";
  for (const sel of [".acc-site .acc-cta-btn", '.acc-site .acc-lang button[aria-pressed="true"]']) {
    const body = block(sel);
    assert.ok(body, `${sel} block exists`);
    const bg = resolve(body.match(/background:\s*([^;]+);/)[1].trim());
    const fg = resolve(body.match(/(?:^|[\s;])color:\s*([^;]+);/)[1].trim());
    assert.ok(contrast(bg, fg) >= 4.5, `${sel}: ${fg} on ${bg} = ${contrast(bg, fg).toFixed(2)}`);
  }
  assert.ok(contrast("#0F766E", "#FFFFFF") >= 4.5 && contrast("#0F766E", "#F4F7FA") >= 4.5);
});

test("header text colours meet WCAG AA on their rows (white brand row, navy nav row)", () => {
  const css = read(THEME);
  // Tailwind defaults used by the brand row: slate-800, amber-700, amber-800, slate-700-ish toggle (#334155)
  for (const [fg, name] of [["#1E293B", "MITTAL slate-800"], ["#B45309", "COLLECTIONS amber-700"], ["#92400E", "tagline amber-800"], ["#334155", "idle EN/HI toggle"]]) {
    assert.ok(contrast(fg, "#FFFFFF") >= 4.5, `${name} on white = ${contrast(fg, "#FFFFFF").toFixed(2)}`);
  }
  assert.match(css, /\.acc-lang button \{\s*color: #334155;/, "idle toggle colour is the one checked above");
  for (const [fg, name] of [["#5EEAD4", "service label"], ["#E2E8F0", "nav links"]]) {
    assert.ok(contrast(fg, "#10243A") >= 4.5, `${name} on navy = ${contrast(fg, "#10243A").toFixed(2)}`);
  }
});

test("page uses the theme variables (no hard-coded shop/teal colours) and anchors clear the sticky header", () => {
  const page = read(PAGE);
  assert.ok(!/\b(bg|text|border|outline)-(teal|slate-900)\b/.test(page.replace(/placeholder:text-slate-500/g, "")), "no hard-coded teal / slate-900 utility colours");
  assert.ok(page.includes("--acc-"), "uses the accounting theme variables");
  assert.ok(!/<Breadcrumbs/.test(page) && !page.includes('components/Breadcrumbs'), "the shop breadcrumb bar is gone (BreadcrumbList JSON-LD is kept)");
  assert.ok(page.includes("buildBreadcrumbJsonLd"), "breadcrumb structured data is kept");
  for (const id of ["ac-services-h", "ac-process-h", "ac-faq-h"]) assert.match(page, new RegExp(`id="${id}" className="scroll-mt-24`));
  assert.match(page, /id="enquiry"[^>]*scroll-mt-2\d|scroll-mt-2\d[^>]*id="enquiry"/);
  assert.ok(page.includes("text-[var(--acc-ink)]"));
});

test("SEO and content are untouched by the layout change: same config, same Seo props", () => {
  const page = read(PAGE);
  assert.ok(page.includes("<Seo") && page.includes("alternateLangs") && page.includes("buildAcJsonLd"));
  assert.ok(page.includes("submitContactMessage") && page.includes('name="website"'), "enquiry form and honeypot unchanged");
  assert.match(page, /<Link to=\{AC_PRIVACY_PATH\} className/, "privacy link under the form opens in the same tab");
});

test("privacy page: the site's CMS policy inside the Accounting layout, canonical stays on the site policy", () => {
  assert.equal(AC_PRIVACY_PATH, "/accounting-services/privacy-policy");
  assert.equal(SITE_PRIVACY_POLICY_PATH, "/policies/privacy-policy");
  assert.match(read(INDEX), /<Route path=\{AC_PRIVACY_PATH\} element=\{<AcPrivacyPolicy \/>\} \/>/);
  const policy = read("src/accounting-services/AcPrivacyPolicy.jsx");
  assert.match(policy, /getPageBySlug\(SLUG\)/);
  assert.match(policy, /url=\{`\$\{SITE_URL\}\$\{SITE_PRIVACY_POLICY_PATH\}`\}/);
  assert.doesNotMatch(policy, /dangerouslySetInnerHTML/);
  const line = (w) => read("src/App.jsx").split("\n").find((l) => l.includes(`<${w} />`));
  for (const w of ["BackToTopButton", "WhatsAppButton", "CompareBar"]) assert.ok(line(w).includes("!isAcPrivacyPage"), w);
  assert.doesNotMatch(read(LAYOUT) + read(PAGE), /to=[^>]*privacy[^>]*target="_blank"|AC_PRIVACY_PATH\}[^>]*target=/i, "never a new tab");
});

test("wordmark and ACCOUNTING SERVICES label scroll to the top of the service page", () => {
  const layout = read(LAYOUT);
  assert.equal(layout.match(/<Link to=\{home\} onClick=\{goTop\}/g)?.length, 2);
  assert.match(layout, /window\.scrollTo\(\{ top: 0/);
});

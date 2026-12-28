// CS Geetika Mittal: Disclaimer (/cs-geetika-mittal/disclaimer) and Useful Links (/cs-geetika-mittal/links).
// Approved wording and the approved 19-link list are asserted EXACTLY; bot-rendered HTML, routing, link
// attributes and the "nothing that must not be there" rules are covered. Privacy Policy is not part of this.
//   node --test scripts/cs-legal-pages.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import middleware, { CS_PAGES } from "../middleware.js";
import { buildCsShell } from "./build-cs-html.mjs";
import { CS_KNOWN_PATHS, BASE_PATH } from "../src/cs-geetika/content.js";
import { DISCLAIMER_PAGE, LINKS_PAGE, linkHost } from "../src/cs-geetika/legalContent.js";

process.env.VITE_API_URL = "https://api.test";
const { default: handler, CS_GEETIKA_COPY: C } = await import("../api/render.js");

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const SITE = "https://www.mittalcollections.com";
const CS_SHELL = buildCsShell(read("index.html"));
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0 Safari/537.36";
const WHATSAPP = "WhatsApp/2.23.20.0";

// ---- the approved content, written out independently of the source files ----------------------------
const APPROVED_BULLETS = [
  "Geetika Mittal is an Associate Member of the Institute of Company Secretaries of India (ICSI) (ACS).",
  "This website is an individual professional profile and does not represent a practising Company Secretary firm or offer professional practice services.",
  "It is not an official website of ICSI and is not affiliated with, approved by or endorsed by ICSI.",
  "The information here is general. It is not professional or legal advice.",
  "External links open other websites controlled by others. Listing a link is not an endorsement or a statement of affiliation.",
];
const APPROVED_NOTICE =
  "The links provided on this page are to external websites of government departments, regulatory authorities, statutory bodies and professional organisations. They are shared solely for general information and convenience. This website is not affiliated with, sponsored by, or endorsed by these organisations. This website does not control or guarantee the accuracy, completeness or availability of information on external websites. Users should refer to the respective official websites for the latest information and applicable requirements.";
const APPROVED_LINKS = [
  ["Professional Institutes", "Institute of Company Secretaries of India (ICSI)", "https://www.icsi.edu/", "icsi.edu"],
  ["Professional Institutes", "Institute of Chartered Accountants of India (ICAI)", "https://www.icai.org/", "icai.org"],
  ["Professional Institutes", "Institute of Cost Accountants of India (ICMAI)", "https://icmai.in/", "icmai.in"],
  ["Corporate Affairs and Tribunals", "Ministry of Corporate Affairs (MCA)", "https://www.mca.gov.in/", "mca.gov.in"],
  ["Corporate Affairs and Tribunals", "National Company Law Tribunal (NCLT)", "https://nclt.gov.in/", "nclt.gov.in"],
  ["Corporate Affairs and Tribunals", "National Company Law Appellate Tribunal (NCLAT)", "https://nclat.nic.in/", "nclat.nic.in"],
  ["Insolvency and Bankruptcy", "Insolvency and Bankruptcy Board of India (IBBI)", "https://ibbi.gov.in/", "ibbi.gov.in"],
  ["Taxation", "GST Portal", "https://www.gst.gov.in/", "gst.gov.in"],
  ["Taxation", "Income Tax Department", "https://www.incometax.gov.in/", "incometax.gov.in"],
  ["Taxation", "Central Board of Indirect Taxes and Customs (CBIC)", "https://www.cbic.gov.in/", "cbic.gov.in"],
  ["Financial Regulators", "Securities and Exchange Board of India (SEBI)", "https://www.sebi.gov.in/", "sebi.gov.in"],
  ["Financial Regulators", "Reserve Bank of India (RBI)", "https://www.rbi.org.in/", "rbi.org.in"],
  ["Competition and Intellectual Property", "Competition Commission of India (CCI)", "https://cci.gov.in/", "cci.gov.in"],
  ["Competition and Intellectual Property", "IP India", "https://ipindia.gov.in/", "ipindia.gov.in"],
  ["Labour and Social Security", "Employees' Provident Fund Organisation (EPFO)", "https://www.epfo.gov.in/", "epfo.gov.in"],
  ["Labour and Social Security", "Employees' State Insurance Corporation (ESIC)", "https://www.esic.gov.in/", "esic.gov.in"],
  ["Labour and Social Security", "Ministry of Labour & Employment", "https://www.labour.gov.in/", "labour.gov.in"],
  ["Trade and MSME", "Directorate General of Foreign Trade (DGFT)", "https://www.dgft.gov.in/", "dgft.gov.in"],
  ["Trade and MSME", "Udyam Registration", "https://udyamregistration.gov.in/", "udyamregistration.gov.in"],
];
const flat = LINKS_PAGE.groups.flatMap((g) => g.links.map((l) => [g.title, l.name, l.url, linkHost(l.url)]));

// ---- bot handler harness (same approach as render-cs-geetika.test.mjs) -------------------------------
globalThis.fetch = async (url) => {
  url = String(url);
  if (url === `${SITE}/cs-geetika.html`) return { ok: true, status: 200, text: async () => CS_SHELL };
  throw new Error(`unexpected fetch ${url}`);
};
async function call(path, ua = WHATSAPP) {
  const out = { status: 200, headers: {}, body: "", redirectTo: null };
  const res = {
    setHeader: (k, v) => { out.headers[k] = v; },
    status(c) { out.status = c; return this; },
    send(b) { out.body = b; return this; },
    redirect(c, u) { out.status = c; out.redirectTo = u; },
  };
  await handler({ query: { path }, headers: { "user-agent": ua, host: "www.mittalcollections.com" } }, res);
  return out;
}
const kind = (res) =>
  res.headers.get("x-middleware-rewrite") ? `rewrite:${new URL(res.headers.get("x-middleware-rewrite")).pathname}`
  : res.headers.get("x-middleware-next") ? "next" : `response:${res.status}`;
const req = (path, ua = BROWSER) => new Request(`${SITE}${path}`, { headers: { "user-agent": ua } });

// ---- content ------------------------------------------------------------------------------------------
test("Disclaimer: approved bullets, title and description, exactly", () => {
  assert.deepEqual(DISCLAIMER_PAGE.bullets, APPROVED_BULLETS);
  assert.equal(DISCLAIMER_PAGE.title, "Disclaimer");
  assert.equal(DISCLAIMER_PAGE.seo.title, "Disclaimer | CS Geetika Mittal, Associate Member, ICSI (ACS)");
  assert.equal(DISCLAIMER_PAGE.seo.description, "Disclaimer for the individual professional profile of CS Geetika Mittal, Associate Member, ICSI (ACS).");
});

test("Useful Links: approved title, description, notice and the exact 19 links in the approved groups", () => {
  assert.equal(LINKS_PAGE.title, "Useful Links");
  assert.equal(LINKS_PAGE.seo.title, "Useful Links | CS Geetika Mittal, Associate Member, ICSI (ACS)");
  assert.equal(LINKS_PAGE.seo.description, "Links to external websites of government departments, regulators, statutory bodies and professional organisations, shared for general information.");
  assert.equal(LINKS_PAGE.notice, APPROVED_NOTICE);
  assert.equal(flat.length, 19);
  assert.deepEqual(flat, APPROVED_LINKS);
  assert.deepEqual(LINKS_PAGE.groups.map((g) => g.title), [
    "Professional Institutes", "Corporate Affairs and Tribunals", "Insolvency and Bankruptcy", "Taxation",
    "Financial Regulators", "Competition and Intellectual Property", "Labour and Social Security", "Trade and MSME",
  ]);
});

test("every link is an https homepage URL (no deep link), unique, with its hostname shown without www", () => {
  const urls = flat.map((l) => l[2]);
  assert.equal(new Set(urls).size, 19);
  assert.equal(new Set(flat.map((l) => l[3])).size, 19);
  for (const url of urls) {
    const u = new URL(url);
    assert.equal(u.protocol, "https:", url);
    assert.equal(u.pathname, "/", `homepage only: ${url}`);
    assert.equal(u.search + u.hash, "", url);
    assert.ok(url.endsWith("/"), url);
    assert.ok(!linkHost(url).startsWith("www."), url);
  }
});

test("nothing that must not be there: no COP, email, brand, competitor, 'Official' in link names, logos", () => {
  const everything = JSON.stringify([DISCLAIMER_PAGE, LINKS_PAGE]);
  assert.ok(!/\bCOP\b|certificate of practice/i.test(everything), "COP / Certificate of Practice");
  assert.ok(!/@|mailto|geetikacs|gmail/i.test(everything), "contact email");
  assert.ok(!/mittal\s+collections/i.test(everything), "shop brand");
  assert.ok(!/company secretary in practice|practising cs|cs firm\b/i.test(everything.replace("practising Company Secretary firm", "")), "practice wording");
  assert.ok(!/vsassociate|pcsindelhi|neetu/i.test(everything), "competitor");
  for (const [, name] of flat) assert.ok(!/official/i.test(name), `"Official" in link name: ${name}`);
  // the word "official" appears only in the approved notice wording (verbatim) and the ICSI bullet
  const stripComments = (src) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
  const comps = ["CsDisclaimer.jsx", "CsLinks.jsx"].map((f) => stripComments(read(`src/cs-geetika/${f}`))).join("\n");
  assert.ok(!/<img|<svg|logo|emblem/i.test(comps), "no logos / emblems / images");
  assert.ok(!/mittal\s+collections/i.test(comps + read("src/cs-geetika/legalContent.js")));
  assert.ok(!/PROFILE\.email|mailto|PROFILE\.phone/.test(read("src/cs-geetika/CsDisclaimer.jsx")), "Disclaimer page code does not use the contact email");
});

test("Links page code: every external link opens in a new tab with noopener noreferrer; both pages use the no-contact-details JSON-LD", () => {
  const links = read("src/cs-geetika/CsLinks.jsx");
  assert.ok(links.includes('target="_blank"') && links.includes('rel="noopener noreferrer"'));
  assert.equal((links.match(/<a\b/g) || []).length, 1, "one <a> template, mapped over the list");
  assert.ok(links.includes("linkHost(link.url)"), "hostname shown");
  assert.match(links, /opens in a new tab/);
  for (const f of ["CsLinks.jsx", "CsDisclaimer.jsx"]) assert.match(read(`src/cs-geetika/${f}`), /<CsSeo [^>]*minimalLd/);
});

// ---- routing, footer, drift ---------------------------------------------------------------------------
test("pages are registered everywhere: client routes, known paths, middleware list, footer links", () => {
  const expected = [BASE_PATH, `${BASE_PATH}/contact`, `${BASE_PATH}/disclaimer`, `${BASE_PATH}/links`];
  assert.deepEqual(CS_KNOWN_PATHS, expected);
  assert.deepEqual(CS_PAGES, expected);
  const routes = read("src/cs-geetika/index.jsx");
  assert.ok(routes.includes('path="disclaimer"') && routes.includes('path="links"') && routes.includes('path="*"'));
  const layout = read("src/cs-geetika/CsLayout.jsx");
  assert.ok(layout.includes("`${BASE_PATH}/disclaimer`") && layout.includes("`${BASE_PATH}/links`"));
  assert.match(layout, />\s*Disclaimer\s*</);
  assert.match(layout, />\s*Useful Links\s*</);
});

test("browsers: both pages get the CS shell (direct URL, refresh, trailing slash, case); bots go to render; typos 404", async () => {
  for (const page of ["disclaimer", "links"]) {
    for (const path of [`/cs-geetika-mittal/${page}`, `/cs-geetika-mittal/${page}/`, `/CS-Geetika-Mittal/${page.toUpperCase()}`]) {
      assert.equal(kind(await middleware(req(path))), "rewrite:/cs-geetika.html", path);
      assert.equal(kind(await middleware(req(path))), "rewrite:/cs-geetika.html", `${path} (refresh)`);
    }
    assert.equal(kind(await middleware(req(`/cs-geetika-mittal/${page}`, WHATSAPP))), "next");
  }
  for (const typo of ["/cs-geetika-mittal/link", "/cs-geetika-mittal/disclaimers", "/cs-geetika-mittal/privacy"]) {
    const res = await middleware(req(typo));
    assert.equal(res.status, 404, typo);
  }
});

test("the sitemap does not list the CS pages (sitemap decision is separate) and vercel.json has an explicit bot rewrite for both", () => {
  assert.ok(!/cs-geetika/i.test(read("api/sitemap.js")), "CS pages must not be in the sitemap yet");
  const v = JSON.parse(read("vercel.json"));
  assert.deepEqual(v.rewrites.filter((r) => r.source.startsWith(BASE_PATH)).map((r) => r.source),
    [BASE_PATH, `${BASE_PATH}/services`, `${BASE_PATH}/contact`, `${BASE_PATH}/disclaimer`, `${BASE_PATH}/links`, `${BASE_PATH}/:path+`]);
});

// ---- bot-rendered HTML --------------------------------------------------------------------------------
test("render.js copy matches the client content (drift check)", () => {
  assert.deepEqual(C.disclaimerPage.bullets, DISCLAIMER_PAGE.bullets);
  assert.deepEqual(C.disclaimerPage.seo, DISCLAIMER_PAGE.seo);
  assert.deepEqual(C.linksPage.seo, LINKS_PAGE.seo);
  assert.equal(C.linksPage.notice, LINKS_PAGE.notice);
  assert.deepEqual(C.linksPage.groups, LINKS_PAGE.groups);
});

for (const ua of [WHATSAPP, "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"]) {
  test(`bot HTML (${ua.slice(0, 9)}): Disclaimer has its metadata, five bullets and no contact details`, async () => {
    const r = await call("/cs-geetika-mittal/disclaimer", ua);
    const h = r.body;
    assert.equal(r.status, 200);
    assert.ok(h.includes(`<title>${DISCLAIMER_PAGE.seo.title}</title>`));
    assert.ok(h.includes(`<meta name="description" content="${DISCLAIMER_PAGE.seo.description}" />`));
    assert.ok(h.includes(`<link rel="canonical" href="${SITE}/cs-geetika-mittal/disclaimer" />`));
    assert.ok(h.includes(`<meta property="og:url" content="${SITE}/cs-geetika-mittal/disclaimer" />`));
    assert.ok(h.includes(`<meta property="og:site_name" content="CS Geetika Mittal" />`));
    const root = h.slice(h.indexOf('<div id="root">'));
    assert.equal((root.match(/<li>/g) || []).length, 5);
    for (const b of APPROVED_BULLETS) assert.ok(root.includes(b.replace(/'/g, "&#39;")) || root.includes(b), b);
    assert.ok(root.includes("<h1>Disclaimer</h1>"));
    // no email / phone anywhere in the whole document (body, JSON-LD, metadata)
    assert.ok(!/geetikacs|@gmail|mailto:|tel:|919971678662/.test(h), "contact details on the Disclaimer page");
    const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
    assert.deepEqual(Object.keys(ld[0]).sort(), ["@context", "@type", "description", "jobTitle", "name", "url"]);
    // COP check on the page's own text (title, description, body, structured data). No HTML stripping needed:
    // `root` is the content of <div id="root"> and the JSON-LD is already parsed.
    const pageText = [DISCLAIMER_PAGE.seo.title, DISCLAIMER_PAGE.seo.description, root, JSON.stringify(ld)].join(" ");
    assert.ok(!/\bCOP\b|certificate of practice/i.test(pageText), "COP");
    assert.ok(!/mittal\s+collections/i.test(h) && !/fonts\.g(oogleapis|static)\.com/.test(h));
    assert.ok(h.includes("G-1HP8PP1ZDM") && !/fbq|fbevents|1309398947938801/i.test(h), "GA4 stays, no Meta Pixel");
  });

  test(`bot HTML (${ua.slice(0, 9)}): Useful Links has its metadata, the notice and 19 real anchors with the right attributes`, async () => {
    const r = await call("/cs-geetika-mittal/links", ua);
    const h = r.body;
    assert.equal(r.status, 200);
    assert.ok(h.includes(`<title>${LINKS_PAGE.seo.title}</title>`));
    assert.ok(h.includes(`<meta name="description" content="${LINKS_PAGE.seo.description}" />`));
    assert.ok(h.includes(`<link rel="canonical" href="${SITE}/cs-geetika-mittal/links" />`));
    const root = h.slice(h.indexOf('<div id="root">'));
    assert.ok(root.includes(APPROVED_NOTICE));
    const anchors = [...root.matchAll(/<a href="(https:\/\/[^"]+)" target="_blank" rel="noopener noreferrer">([^<]+)<\/a> \(([^)]+)\)/g)];
    assert.equal(anchors.length, 19);
    assert.deepEqual(anchors.map((a) => a[1]), APPROVED_LINKS.map((l) => l[2]));
    assert.deepEqual(anchors.map((a) => a[3]), APPROVED_LINKS.map((l) => l[3]));
    assert.equal((root.match(/<h2>/g) || []).length, 8);
    assert.ok(!/<a [^>]*href="(?!https:\/\/(?!www\.mittalcollections))[^"]*"/.test(root.replace(/<a href="https:\/\/[^"]+" target="_blank" rel="noopener noreferrer">/g, "")), "only external anchors in the body");
    assert.ok(!/geetikacs|@gmail|mailto:|tel:|919971678662/.test(h), "contact details on the Links page");
    const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
    assert.deepEqual(Object.keys(ld[0]).sort(), ["@context", "@type", "description", "jobTitle", "name", "url"]);
    assert.ok(!/mittal\s+collections/i.test(h) && !/fonts\.g(oogleapis|static)\.com/.test(h));
    assert.ok(!/vsassociate|pcsindelhi/i.test(h));
  });
}

test("bots: unknown CS URLs are still a genuine 404; services still 301; contact page unchanged", async () => {
  assert.equal((await call("/cs-geetika-mittal/privacy")).status, 404);
  assert.equal((await call("/cs-geetika-mittal/link")).status, 404);
  assert.equal((await call("/cs-geetika-mittal/services")).status, 301);
  const contact = await call("/cs-geetika-mittal/contact");
  assert.equal(contact.status, 200);
  assert.ok(contact.body.includes("geetikacs.jindal@gmail.com"), "Contact page still shows the email (only Disclaimer/Links must not)");
});

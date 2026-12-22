// CS Geetika Mittal homepage redesign (Phase 1, Design Specification v1.1, owner/reviewer-approved).
// Covers: header, hero (one CTA, no photo), four-cell fact strip with NO standalone "Company Secretary",
// ICSI non-affiliation banner (exact approved sentence), About anchor, contrast, human/bot parity.
//   node --test scripts/cs-home-phase1.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import * as content from "../src/cs-geetika/content.js";
import { DISCLAIMER_PAGE, LINKS_PAGE } from "../src/cs-geetika/legalContent.js";

process.env.VITE_API_URL = "https://api.test";
const { default: handler, CS_GEETIKA_COPY: C } = await import("../api/render.js");
const { buildCsShell } = await import("./build-cs-html.mjs");

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const SITE = "https://www.mittalcollections.com";
const CS_SHELL = buildCsShell(read("index.html"));
globalThis.fetch = async (url) => {
  assert.equal(String(url), `${SITE}/cs-geetika.html`, "CS bot pages fetch only the CS shell");
  return { ok: true, status: 200, text: async () => CS_SHELL };
};
async function bot(path) {
  const out = { status: 200, body: "" };
  const res = {
    setHeader() {},
    status(c) { out.status = c; return this; },
    send(b) { out.body = b; return this; },
    redirect(c) { out.status = c; },
  };
  await handler({ query: { path }, headers: { "user-agent": "WhatsApp/2.23", host: "www.mittalcollections.com" } }, res);
  return out;
}

const home = read("src/cs-geetika/CsHome.jsx");
const layout = read("src/cs-geetika/CsLayout.jsx");
const theme = read("src/cs-geetika/cs-theme.css");
const cards = read("src/cs-geetika/CsContactCards.jsx");
const ICSI_SENTENCE = "It is not an official website of ICSI and is not affiliated with, approved by or endorsed by ICSI.";
// "Company Secretary" on its own. The institution name "Institute of Company Secretaries of India" must stay.
const standalone = (s) => /\bCompany Secretary\b/.test(s);

test("qualifications: only B.Com; no standalone Company Secretary anywhere in the profile data", () => {
  assert.deepEqual(content.PROFILE.qualifications.map((q) => q.title), ["Bachelor of Commerce (B.Com)"]);
  assert.ok(!standalone(JSON.stringify(content.PROFILE)), "no standalone Company Secretary in PROFILE");
  assert.ok(content.PROFILE.about[0].includes("Institute of Company Secretaries of India (ICSI)"), "institution name is kept");
  assert.ok(!standalone(content.PROFILE.about.join(" ")));
});

test("HOME_STRIP: exact groups, items and order (Qualifications, Professional membership, Areas of focus)", () => {
  assert.deepEqual(content.HOME_STRIP, [
    { group: "Qualifications", items: ["Bachelor of Commerce (B.Com)"] },
    { group: "Professional membership", items: ["Associate Member, ICSI (ACS)"] },
    { group: "Areas of focus", items: ["Company law", "Corporate compliance"] },
  ]);
  assert.equal(content.HOME_STRIP[1].items[0], content.PROFILE.designation, "membership shown from the verified designation");
});

test("ICSI banner sentence: exact, and identical to the approved Disclaimer-page bullet (cannot drift)", () => {
  assert.equal(content.ICSI_NOTICE, ICSI_SENTENCE);
  assert.equal(content.ICSI_NOTICE, DISCLAIMER_PAGE.bullets[2]);
  assert.equal(C.icsiNotice, content.ICSI_NOTICE, "bot copy mirrors it");
});

test("homepage source: strip, about, cards and banner come from the shared content (not retyped)", () => {
  for (const needle of ["HOME_STRIP", "PROFILE.about", "ICSI_NOTICE", "CONTACT_NOTE", "LINKS_PAGE.seo.description", "id=\"about\""]) {
    assert.ok(home.includes(needle), `CsHome uses ${needle}`);
  }
  assert.ok(home.includes("CsContactCards") && home.includes("columns={1}"), "Contact card is a single column list");
  assert.ok(home.includes("`${BASE_PATH}/links`") && home.includes("`${BASE_PATH}/disclaimer`") && home.includes("`${BASE_PATH}/contact`"));
});

test("hero has exactly one button-style CTA; no photo, form, first-person copy or unsupported claims", () => {
  assert.equal((home.match(/\bcs-btn(?![-\w])/g) || []).length, 1, "one .cs-btn on the homepage (hero Contact)");
  assert.ok(!/<img\b/.test(home), "no photo on the homepage");
  assert.ok(!/<form\b/.test(home));
  assert.ok(!/\bI am\b|\bmy focus\b/i.test(home));
  assert.ok(!/governance|trusted|curated|sebi|official links/i.test(home), "no unsupported claim words");
  assert.ok(!/mittal collections/i.test(home + layout));
  assert.ok(!standalone(home), "no standalone Company Secretary in the homepage source");
});

test("header: About (#about) · Useful Links · Disclaimer · Contact, no hamburger; footer unchanged", () => {
  const order = ["#about", "/links", "/disclaimer", "/contact"].map((p) => layout.indexOf(p, layout.indexOf("<nav")));
  assert.ok(order.every((i) => i > 0) && [...order].sort((a, b) => a - b).join() === order.join(), "nav order");
  assert.ok(/hash:\s*"#about"|BASE_PATH\}#about/.test(layout), "About links to the homepage #about");
  assert.ok(!/aria-expanded|hamburger|menuOpen/.test(layout), "no hamburger on mobile: links wrap to a second row");
  assert.ok(layout.includes("{DISCLAIMER}"), "footer disclaimer sentence kept");
  assert.ok(layout.includes("<CsVisitTracker />"));
  assert.match(layout, />\s*Disclaimer\s*</);
  assert.match(layout, />\s*Useful Links\s*</);
});

test("About anchor: scrolls after mount, on back/forward, respects reduced motion", () => {
  assert.ok(home.includes("useLocation") && home.includes("scrollIntoView"));
  assert.ok(home.includes("prefers-reduced-motion: reduce"), "instant jump when reduced motion is set");
  assert.ok(home.includes("location.hash") && home.includes("location.key"), "re-runs on every navigation to #about");
});

test("contact cards: single-column prop; default two columns unchanged", () => {
  assert.ok(cards.includes("columns = 2"));
  assert.ok(cards.includes("grid-cols-1") && cards.includes("sm:grid-cols-2"));
});

// ---- contrast from the real CSS values --------------------------------------------------------
const hex = (name) => {
  const m = theme.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(m, `--${name} defined`);
  return m[1];
};
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

test("palette: approved HEX values; text pairs reach 4.5:1; decorative gold is never used as text", () => {
  assert.equal(hex("cs-navy").toUpperCase(), "#0F2347");
  assert.equal(hex("cs-ivory").toUpperCase(), "#FAF7F0");
  assert.equal(hex("cs-ivory-2").toUpperCase(), "#F1EBDD");
  assert.equal(hex("cs-gold").toUpperCase(), "#B08D57");
  assert.equal(hex("cs-gold-text").toUpperCase(), "#7A5C26");
  const pairs = [
    ["cs-gold-text", "cs-ivory"], ["cs-gold-text", "cs-ivory-2"], ["cs-muted", "cs-ivory"], ["cs-muted", "cs-ivory-2"],
    ["cs-ink", "cs-ivory"], ["cs-navy", "cs-ivory"], ["cs-navy", "cs-ivory-2"], ["cs-gold-soft", "cs-navy"],
  ];
  for (const [fg, bg] of pairs) assert.ok(ratio(hex(fg), hex(bg)) >= 4.5, `${fg} on ${bg} = ${ratio(hex(fg), hex(bg)).toFixed(2)}`);
  assert.ok(ratio("#FFFFFF", hex("cs-navy")) >= 4.5, "white on navy (hero button)");
  for (const f of fs.readdirSync(new URL("../src/cs-geetika/", import.meta.url)).filter((n) => n.endsWith(".jsx"))) {
    assert.ok(!read(`src/cs-geetika/${f}`).includes("text-[var(--cs-gold)]"), `${f}: decorative gold must not colour text`);
  }
});

// ---- human / bot parity -----------------------------------------------------------------------
test("bot home body: same facts in the same order as the human page, banner sentence included", async () => {
  const r = await bot("/cs-geetika-mittal");
  assert.equal(r.status, 200);
  const h = r.body;
  assert.ok(!standalone(h), "no standalone Company Secretary in bot HTML");
  const seq = [
    content.PROFILE.name,
    ...content.PROFILE.about,
    ...content.HOME_STRIP.flatMap((g) => [g.group, ...g.items]),
    content.ICSI_NOTICE,
  ];
  let at = 0;
  for (const t of seq) {
    const i = h.indexOf(t, at);
    assert.ok(i >= 0, `bot HTML has, in order: ${t}`);
    at = i + t.length;
  }
  assert.ok(h.includes(LINKS_PAGE.seo.description), "Useful Links card text");
  assert.ok(h.includes(content.CONTACT_NOTE), "Contact card text");
  assert.ok(h.includes(`href="${SITE}/cs-geetika-mittal/links"`));
  assert.ok(h.includes(`href="${SITE}/cs-geetika-mittal/disclaimer"`));
  assert.ok(h.includes(`href="${SITE}/cs-geetika-mittal/contact"`));
  for (const href of ['href="mailto:geetikacs.jindal@gmail.com"', 'href="tel:+919971678662"', 'href="https://wa.me/919971678662"']) {
    assert.ok(h.includes(href), href);
  }
  assert.ok(!/mittal collections/i.test(h.slice(h.indexOf("<body"))), "no shop brand in the bot body");
});

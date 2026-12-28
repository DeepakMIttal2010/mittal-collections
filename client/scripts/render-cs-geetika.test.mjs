// CS Geetika Mittal profile site (/cs-geetika-mittal): the HTTP response a
// non-JS bot (WhatsApp/Facebook/LinkedIn/Googlebot first pass) gets from
// api/render.js must carry this page's own metadata -- never the shop's --
// and the hand-kept copy there must match client/src/cs-geetika/content.js.
//   node --test scripts/render-cs-geetika.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

process.env.VITE_API_URL = "https://api.test";
const { default: handler, CS_GEETIKA_COPY: C, shellPathFor } = await import("../api/render.js");
const { buildCsShell } = await import("./build-cs-html.mjs");
const content = await import("../src/cs-geetika/content.js");

const SITE = "https://www.mittalcollections.com";
const SHELL = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const CS_SHELL = buildCsShell(SHELL);
let csShellMode = "ok"; // "ok" | "fail"
let fetchedShells = [];
let apiCalls = 0;
globalThis.fetch = async (url) => {
  url = String(url);
  if (url === `${SITE}/index.html`) { fetchedShells.push("/index.html"); return { ok: true, status: 200, text: async () => SHELL }; }
  if (url === `${SITE}/cs-geetika.html`) {
    fetchedShells.push("/cs-geetika.html");
    if (csShellMode === "fail") return { ok: false, status: 404, text: async () => "The page could not be found" };
    return { ok: true, status: 200, text: async () => CS_SHELL };
  }
  apiCalls += 1; // the CS branch must not touch the shop API at all
  throw new Error(`unexpected fetch ${url}`);
};

async function call(path, ua = "WhatsApp/2.23") {
  const headers = {};
  const out = { status: 200, headers, body: "", redirectTo: null };
  const res = {
    setHeader: (k, v) => { headers[k] = v; },
    status(c) { out.status = c; return this; },
    send(b) { out.body = b; return this; },
    redirect(c, u) { out.status = c; out.redirectTo = u; },
  };
  await handler({ query: { path }, headers: { "user-agent": ua, host: "www.mittalcollections.com" } }, res);
  return out;
}

test("hand-kept copy matches the client content module", () => {
  assert.equal(C.basePath, content.BASE_PATH);
  assert.equal(C.name, content.PROFILE.name);
  assert.equal(C.designation, content.PROFILE.designation);
  assert.equal(C.tagline, content.PROFILE.tagline);
  assert.equal(C.membership, content.PROFILE.membership);
  assert.deepEqual(C.about, content.PROFILE.about);
  assert.deepEqual(C.seo, content.HOME_SEO);
  assert.equal(C.city, content.PROFILE.city);
  assert.equal(C.email, content.PROFILE.email);
  assert.equal(C.phone, content.PROFILE.phone);
  assert.equal(C.phoneDisplay, content.PROFILE.phoneDisplay);
  assert.deepEqual(C.qualifications, content.PROFILE.qualifications);
  assert.deepEqual(C.interests, content.PROFILE.interests);
  assert.equal(content.PHOTO_SRC, "", "no photo configured: bot copy and monogram assume none");
  assert.deepEqual(C.contactSeo, content.CONTACT_SEO);
  assert.equal(C.contactNote, content.CONTACT_NOTE);
  assert.equal(C.ogImagePath, content.OG_IMAGE_PATH);
  assert.equal(C.disclaimer, content.DISCLAIMER);
  assert.equal(C.icsiNotice, content.ICSI_NOTICE);
  assert.ok(fs.existsSync(new URL(`../public${content.OG_IMAGE_PATH}`, import.meta.url)), "og image file exists");
});

test("practice services stay disabled (render.js 301s /services; update both when flipping)", () => {
  assert.equal(content.PRACTICE_SERVICES_ENABLED, false);
});

test("bot gets CS-specific head tags in the initial HTML", async () => {
  const r = await call("/cs-geetika-mittal");
  const h = r.body;
  assert.equal(r.status, 200);
  assert.equal(apiCalls, 0);
  assert.match(h, /<title>CS Geetika Mittal \| Associate Member, ICSI \(ACS\)<\/title>/);
  assert.ok(h.includes(`<meta name="description" content="${C.seo.description}" />`));
  assert.ok(h.includes(`<link rel="canonical" href="${SITE}/cs-geetika-mittal" />`));
  assert.ok(h.includes(`<meta property="og:url" content="${SITE}/cs-geetika-mittal" />`));
  assert.ok(h.includes(`<meta property="og:title" content="${C.seo.title}" />`));
  assert.ok(h.includes(`<meta property="og:description" content="${C.seo.description}" />`));
  assert.ok(h.includes(`<meta property="og:image" content="${SITE}/cs-geetika/og.png" />`));
  assert.ok(h.includes(`<meta property="og:site_name" content="CS Geetika Mittal" />`));
  assert.ok(h.includes('<meta name="twitter:card" content="summary_large_image" />'));
  assert.ok(h.includes(`<meta name="twitter:image" content="${SITE}/cs-geetika/og.png" />`));
  const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(ld[0]["@type"], "Person");
  assert.equal(ld[0].jobTitle, "Associate Member, ICSI (ACS)");
  assert.equal(ld.length, 1, "no shop Organization/Store schema");
  assert.ok(!/<meta name="robots"/.test(h), "page must stay indexable");
  // body copy for non-JS readers
  assert.match(h, /<div id="root">[\s\S]*<h1>CS Geetika Mittal<\/h1>/);
  assert.ok(h.includes(C.disclaimer));
});

test("no shop metadata or practising claims in the generated tags/body", async () => {
  const r = await call("/cs-geetika-mittal");
  const tags = r.body.slice(r.body.lastIndexOf("<title>"), r.body.indexOf("</head>"));
  assert.ok(!tags.includes("Mittal Collections"), "shop name in generated head tags");
  for (const s of ["bedsheet", "Bedsheet", "Home Furnishing", "HomeGoodsStore", "res.cloudinary.com"]) {
    assert.ok(!tags.includes(s), `generated head leaks ${s}`);
  }
  const root = r.body.slice(r.body.indexOf('<div id="root">'));
  assert.ok(!/Practi[sc]ing|in Practice|CS firm|Proprietor/i.test(root), "practising wording in body");
});

test("services 301s to the base page for bots; deeper/unknown paths 404", async () => {
  const s = await call("/cs-geetika-mittal/services");
  assert.equal(s.status, 301);
  assert.equal(s.redirectTo, `${SITE}/cs-geetika-mittal`);
  assert.equal((await call("/cs-geetika-mittal/nope")).status, 404);
  assert.equal((await call("/cs-geetika-mittal/services/x")).status, 404);
});

test("trailing slash from the rewrite still resolves", async () => {
  assert.equal((await call("/cs-geetika-mittal/")).status, 200);
});

test("About bot body carries qualifications and a contact link", async () => {
  const h = (await call("/cs-geetika-mittal")).body;
  assert.match(h, /<li>Bachelor of Commerce \(B\.Com\)<\/li>/);
  assert.match(h, /<h2>Professional membership<\/h2>\s*<ul><li>Associate Member, ICSI \(ACS\)<\/li><\/ul>/);
  assert.ok(!/\bCompany Secretary\b/.test(h), "no standalone Company Secretary (the institution name stays)");
  assert.match(h, /<li>Company law<\/li>/);
  assert.match(h, /<li>Corporate compliance<\/li>/);
  assert.ok(h.includes(`href="${SITE}/cs-geetika-mittal/contact"`));
});

test("bot gets the Contact page: own tags, clickable email/phone/WhatsApp, no address or form", async () => {
  const r = await call("/cs-geetika-mittal/contact");
  const h = r.body;
  assert.equal(r.status, 200);
  assert.equal(apiCalls, 0);
  assert.match(h, /<title>Contact \| CS Geetika Mittal, Associate Member, ICSI \(ACS\)<\/title>/);
  assert.ok(h.includes(`<link rel="canonical" href="${SITE}/cs-geetika-mittal/contact" />`));
  assert.ok(h.includes(`<meta property="og:url" content="${SITE}/cs-geetika-mittal/contact" />`));
  assert.ok(h.includes('href="mailto:geetikacs.jindal@gmail.com"'));
  assert.ok(h.includes('href="tel:+919971678662"'));
  assert.ok(h.includes('href="https://wa.me/919971678662"'));
  assert.ok(h.includes("Ghaziabad, Uttar Pradesh, India"));
  const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(ld[0]["@type"], "Person");
  assert.equal(ld[0].email, "geetikacs.jindal@gmail.com");
  assert.equal(ld[0].telephone, "+919971678662");
  assert.deepEqual(Object.keys(ld[0].address).sort(), ["@type", "addressCountry", "addressLocality", "addressRegion"]);
  const root = h.slice(h.indexOf('<div id="root">'));
  assert.ok(!/<form|<input|book|appointment|enquir|streetAddress/i.test(root + JSON.stringify(ld)), "no form/booking/street address");
});

test("CS bot pages are built on the CS shell: whole head free of shop branding and Google Fonts", async () => {
  fetchedShells = [];
  const r = await call("/cs-geetika-mittal");
  const head = r.body.slice(0, r.body.indexOf("</head>"));
  assert.deepEqual(fetchedShells, ["/cs-geetika.html"], "only the CS shell is fetched for CS paths");
  assert.ok(head.includes('<link rel="manifest" href="/cs-geetika/manifest.json" />'));
  assert.ok(head.includes('<link rel="icon" type="image/svg+xml" href="/cs-geetika/favicon.svg" />'));
  assert.ok(head.includes('<meta name="apple-mobile-web-app-title" content="CS Geetika Mittal" />'));
  assert.ok(!/mittal\s+collections/i.test(head), "shop brand in the bot head");
  assert.ok(!/fonts\.g(oogleapis|static)\.com/.test(head), "Google Fonts in the bot head");
  assert.ok(!/mittal\s+collections/i.test(r.body), "shop brand anywhere in the bot HTML");
  // GA4 stays; the Meta Pixel is not on the CS site
  assert.ok(r.body.includes("G-1HP8PP1ZDM"));
  assert.ok(!/fbq|fbevents|connect\.facebook|1309398947938801/i.test(r.body), "Meta Pixel in the bot HTML");
});

test("CS URLs in any letter case use the CS shell for bots: still a 404, no Meta Pixel, no shop brand", async () => {
  for (const p of ["/CS-Geetika-Mittal", "/CS-GEETIKA-MITTAL/Contact", "/Cs-Geetika-Mittal/", "/CS-Geetika-Mittal/nope", "/cs-geetika-mittal/Contact"]) {
    for (const ua of ["Googlebot/2.1", "WhatsApp/2.23"]) {
      fetchedShells = [];
      const r = await call(p, ua);
      assert.equal(r.status, 404, p);
      assert.deepEqual(fetchedShells, ["/cs-geetika.html"], p);
      assert.ok(r.body.includes("G-1HP8PP1ZDM"), `GA4 on ${p}`);
      assert.ok(!/fbq|fbevents|connect\.facebook|1309398947938801|mittal\s+collections/i.test(r.body), p);
    }
  }
  for (const p of ["/CS-Geetika-Mittalx", "/CS-Geetika/og.png", "/Category/bedsheets"]) assert.equal(shellPathFor(p), "/index.html", p);
});

test("unknown CS URLs: genuine 404 for bots too, with the CS shell", async () => {
  fetchedShells = [];
  const r = await call("/cs-geetika-mittal/privacy", "Googlebot/2.1");
  assert.equal(r.status, 404);
  assert.deepEqual(fetchedShells, ["/cs-geetika.html"]);
  assert.ok(r.body.includes("/cs-geetika/manifest.json") && !/mittal\s+collections/i.test(r.body));
});

test("if the CS shell cannot be fetched, bots get a minimal unbranded shell, never the shop shell or an error page", async () => {
  csShellMode = "fail";
  try {
    fetchedShells = [];
    const r = await call("/cs-geetika-mittal");
    assert.equal(r.status, 200);
    assert.deepEqual(fetchedShells, ["/cs-geetika.html"], "does not fall back to index.html");
    assert.ok(!r.body.includes("could not be found"), "error page text must not become the shell");
    assert.ok(!/mittal\s+collections/i.test(r.body));
    assert.ok(r.body.includes("<title>CS Geetika Mittal | Associate Member, ICSI (ACS)</title>"), "CS meta is still injected");
  } finally {
    csShellMode = "ok";
  }
});

test("shop paths keep using the shop shell (index.html) in render.js", async () => {
  assert.equal(shellPathFor("/about"), "/index.html");
  assert.equal(shellPathFor("/cs-geetika-mittal"), "/cs-geetika.html");
  assert.equal(shellPathFor("/cs-geetika-mittal", false), "/index.html", "kill switch off");
  fetchedShells = [];
  const r = await call("/definitely-not-a-page"); // 404 path: needs no shop API
  assert.equal(r.status, 404);
  assert.deepEqual(fetchedShells, ["/index.html"]);
  assert.ok(r.body.includes('<meta name="apple-mobile-web-app-title" content="Mittal Collections" />'), "shop shell unchanged");
});

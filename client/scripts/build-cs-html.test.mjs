// CS Geetika Mittal HTML shell (dist/cs-geetika.html, built from index.html) and its assets.
// The shell must carry the CS identity (icons, manifest, iOS title), no Google Fonts, no shop brand,
// and the GA4 / Meta Pixel block must stay byte-for-byte identical to index.html.
//   node --test scripts/build-cs-html.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";

import { buildCsShell, CS_SHELL_REWRITES } from "./build-cs-html.mjs";
import { BASE_PATH } from "../src/cs-geetika/content.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const INDEX = read("index.html");
const CS = buildCsShell(INDEX);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const trackerBlock = (html) => (html.match(/<script>\s*var isLocalHost[\s\S]*?<\/script>/) || [])[0];

test("CS shell carries the CS icons, manifest and iOS title", () => {
  assert.match(CS, /<link rel="icon" type="image\/svg\+xml" href="\/cs-geetika\/favicon\.svg" \/>/);
  assert.match(CS, /<link rel="icon" type="image\/png" href="\/cs-geetika\/favicon-32\.png" \/>/);
  assert.match(CS, /<link rel="manifest" href="\/cs-geetika\/manifest\.json" \/>/);
  assert.match(CS, /<link rel="apple-touch-icon" href="\/cs-geetika\/apple-touch-icon\.png" \/>/);
  assert.match(CS, /<meta name="apple-mobile-web-app-title" content="CS Geetika Mittal" \/>/);
  for (const shopAsset of ['href="/favicon.svg"', 'href="/favicon-32.png"', 'href="/manifest.json"', 'href="/apple-touch-icon.png"']) {
    assert.ok(!CS.includes(shopAsset), `shop asset still referenced: ${shopAsset}`);
  }
});

test("CS shell has no shop brand and no Google Fonts", () => {
  assert.ok(!/mittal\s+collections/i.test(CS), "shop brand name in the CS shell");
  assert.ok(!/fonts\.g(oogleapis|static)\.com/.test(CS), "Google Fonts reference in the CS shell");
  assert.ok(/fonts\.googleapis\.com/.test(INDEX), "sanity: the shop shell still uses Google Fonts");
  // the shop shell is not modified by this build step
  assert.ok(/mittal collections/i.test(INDEX));
});

test("GA4 and Meta Pixel block is byte-identical, with the same IDs and events", () => {
  const a = trackerBlock(INDEX), b = trackerBlock(CS);
  assert.ok(a && b, "tracker block found in both");
  assert.equal(b, a, "tracker block differs");
  assert.equal(sha(b), sha(a));
  for (const html of [INDEX, CS]) {
    assert.equal((html.match(/G-1HP8PP1ZDM/g) || []).length, 2); // config() + gtag.js URL
    assert.equal((html.match(/1309398947938801/g) || []).length, 1);
    assert.ok(html.includes('gtag("config", "G-1HP8PP1ZDM")'));
    assert.ok(html.includes('fbq("init", "1309398947938801")'));
    assert.ok(html.includes('fbq("track", "PageView")'));
    assert.ok(html.includes("https://www.googletagmanager.com/gtag/js?id=G-1HP8PP1ZDM"));
    assert.ok(html.includes("https://connect.facebook.net/en_US/fbevents.js"));
  }
});

test("only the intended tags differ; every other line is unchanged", () => {
  const lines = (h) => h.split("\n").map((l) => l.trim()).filter(Boolean);
  const count = (arr) => arr.reduce((m, l) => m.set(l, (m.get(l) || 0) + 1), new Map());
  const before = count(lines(INDEX)), after = count(lines(CS));
  const removed = [], added = [];
  for (const [l, n] of before) if ((after.get(l) || 0) < n) removed.push(l);
  for (const [l, n] of after) if ((before.get(l) || 0) < n) added.push(l);
  assert.deepEqual(added.sort(), [
    '<link rel="apple-touch-icon" href="/cs-geetika/apple-touch-icon.png" />',
    '<link rel="icon" type="image/png" href="/cs-geetika/favicon-32.png" />',
    '<link rel="icon" type="image/svg+xml" href="/cs-geetika/favicon.svg" />',
    '<link rel="manifest" href="/cs-geetika/manifest.json" />',
    '<meta name="apple-mobile-web-app-title" content="CS Geetika Mittal" />',
  ].sort());
  // what was removed: the 4 replaced tags + the Google Fonts block (5 lines + noscript wrapper pieces)
  for (const l of removed) {
    assert.ok(/favicon|manifest|apple-touch-icon|apple-mobile-web-app-title|fonts\.g|<noscript>|<\/noscript>|rel="preload"|as="style"|onload=|href="https:\/\/fonts|^\/?>$|^rel="|^>$|^\/>$|^href=|^type=|^crossorigin|<link$|^<link\b/.test(l) || /^[<>/]*$/.test(l),
      `unexpected removed line: ${l}`);
  }
  // the API preconnect, viewport, charset and the app entry script are still there
  assert.ok(CS.includes('<link rel="preconnect" href="https://mittal-collections-api.onrender.com" />'));
  assert.ok(CS.includes('<meta name="viewport" content="width=device-width, initial-scale=1.0" />'));
  assert.ok(CS.includes('<script type="module" src="/src/main.jsx"></script>'));
});

test("the build fails loudly when an expected tag is missing or the brand survives", () => {
  assert.throws(() => buildCsShell(INDEX.replace('<link rel="manifest" href="/manifest.json" />', "")), /manifest/);
  assert.throws(() => buildCsShell(INDEX.replace('<meta name="apple-mobile-web-app-title" content="Mittal Collections" />', "")), /apple web app title/);
  assert.throws(() => buildCsShell(INDEX.replace("</head>", "<!-- Mittal Collections --></head>")), /brand name survived/);
  assert.throws(() => buildCsShell(CS), /expected exactly 1 match/, "an already-built shell is not rewritten twice");
  assert.equal(CS_SHELL_REWRITES.length, 9);
});

// ---- assets -------------------------------------------------------------------------------
const pngSize = (file) => {
  const b = fs.readFileSync(new URL(`../public/cs-geetika/${file}`, import.meta.url));
  assert.equal(b.subarray(1, 4).toString("latin1"), "PNG", `${file} is a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

test("icon files exist with the approved sizes; the SVG has no text or font reference", () => {
  assert.deepEqual(pngSize("favicon-32.png"), [32, 32]);
  assert.deepEqual(pngSize("apple-touch-icon.png"), [180, 180]);
  assert.deepEqual(pngSize("icon-192.png"), [192, 192]);
  assert.deepEqual(pngSize("icon-512.png"), [512, 512]);
  const svg = read("public/cs-geetika/favicon.svg");
  assert.match(svg, /^<svg /);
  assert.ok(!/<text|font-family|font-size/.test(svg), "favicon.svg must be outlined paths only");
  assert.equal((svg.match(/<path /g) || []).length, 2);
  assert.ok(svg.includes("#0f2347") && svg.includes("#dcc391"));
});

test("manifest: CS identity, browser display, scope covers start_url, icons resolve", () => {
  const m = JSON.parse(read("public/cs-geetika/manifest.json"));
  assert.equal(m.name, "CS Geetika Mittal");
  assert.equal(m.short_name, "CS Geetika");
  assert.equal(m.display, "browser");
  assert.equal(m.start_url, BASE_PATH);
  assert.equal(m.scope, BASE_PATH);
  assert.ok(m.start_url === m.scope || m.start_url.startsWith(`${m.scope}/`));
  assert.ok(!/mittal\s+collections/i.test(JSON.stringify(m)));
  assert.deepEqual(m.icons.map((i) => i.sizes).sort(), ["192x192", "512x512"]);
  for (const icon of m.icons) {
    assert.ok(icon.src.startsWith("/cs-geetika/"));
    assert.ok(fs.existsSync(new URL(`../public${icon.src}`, import.meta.url)), `${icon.src} exists`);
  }
});

test("icon sources keep the font licence notes with them", () => {
  const notes = read("src/cs-geetika/icon-assets/ASSET-NOTES.md");
  assert.match(notes, /Noto Serif/);
  assert.match(notes, /SIL Open Font License/);
  assert.match(read("src/cs-geetika/icon-assets/OFL.txt"), /SIL OPEN FONT LICENSE Version 1\.1/);
});

// Runs only after `npm run build` (dist/ is not committed): the real built files, not just the transform.
const builtIndex = new URL("../dist/index.html", import.meta.url);
const builtCs = new URL("../dist/cs-geetika.html", import.meta.url);
test("built dist/cs-geetika.html: CS identity, tracker block identical to the built index.html", { skip: !fs.existsSync(builtCs) && "dist/ not built" }, () => {
  const a = fs.readFileSync(builtIndex, "utf8"), b = fs.readFileSync(builtCs, "utf8");
  assert.equal(trackerBlock(b), trackerBlock(a));
  assert.ok(!/mittal\s+collections/i.test(b) && !/fonts\.g(oogleapis|static)\.com/.test(b));
  assert.ok(b.includes('/cs-geetika/manifest.json') && b.includes('content="CS Geetika Mittal"'));
  // every hashed asset the CS shell loads exists in dist/assets
  for (const [, file] of b.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)) {
    assert.ok(fs.existsSync(new URL(`../dist/assets/${file}`, import.meta.url)), `missing dist/assets/${file}`);
  }
});

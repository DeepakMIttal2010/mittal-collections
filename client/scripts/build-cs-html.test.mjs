// CS Geetika Mittal HTML shell (dist/cs-geetika.html, built from index.html) and its assets.
// The shell must carry the CS identity (icons, manifest, iOS title), no Google Fonts, no shop brand
// and no Meta Pixel; the GA4 code must stay byte-for-byte identical to index.html.
//   node --test scripts/build-cs-html.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";

import { buildCsShell, CS_SHELL_REWRITES } from "./build-cs-html.mjs";
import { BASE_PATH, CS_KNOWN_PATHS } from "../src/cs-geetika/content.js";
import { IT_OTHER_SERVICES } from "../src/config/itServices.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const INDEX = read("index.html");
const CS = buildCsShell(INDEX);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
// The body of the inline tracker script. Plain string search on our own file, not an HTML-matching regex.
const trackerBlock = (html) => {
  const at = html.indexOf('gtag("config"');
  const start = html.lastIndexOf("<script>", at), end = html.indexOf("</" + "script>", at);
  return at === -1 || start === -1 || end === -1 ? undefined : html.slice(start + "<script>".length, end);
};
const META = /fbq|fbevents|connect\.facebook|facebook\.com\/tr|1309398947938801/i;
// Splits the shop's tracker script into [GA4 part, Meta part, closing brace].
const splitTracker = (html) => {
  const block = trackerBlock(html).replace(/\r\n/g, "\n");
  const from = block.indexOf("\n        // Meta (Facebook) Pixel"), to = block.lastIndexOf("\n      }");
  assert.ok(from > 0 && to > from, "Meta Pixel part found in the shop shell");
  return [block.slice(0, from), block.slice(from, to), block.slice(to)];
};
// Runs a shell's tracker script as a browser on the live site would.
const runTracker = (html, pathname) => {
  const scripts = [];
  const sandbox = {
    history: { pushState() {}, replaceState() {} },
    location: { hostname: "www.mittalcollections.com", pathname },
    document: { createElement: () => ({}), head: { appendChild: (el) => scripts.push(el.src) } },
    addEventListener: (type, fn) => type === "load" && fn(),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(trackerBlock(html), sandbox);
  return { ga: (sandbox.dataLayer || []).map((a) => [a[0], a[1]]), fbq: typeof sandbox.fbq, _fbq: typeof sandbox._fbq, scripts };
};
const GA_SRC = "https://www.googletagmanager.com/gtag/js?id=G-1HP8PP1ZDM";
const META_SRC = "https://connect.facebook.net/en_US/fbevents.js";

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

test("the CS shell has no Meta Pixel; its GA4 code is byte-identical to the shop's", () => {
  assert.ok(!META.test(CS), "Meta Pixel in the CS shell");
  const [ga, meta, close] = splitTracker(INDEX);
  assert.ok(META.test(meta) && !/gtag\(|G-1HP8PP1ZDM/.test(meta), "only Meta code is removed");
  assert.equal(sha(trackerBlock(CS).replace(/\r\n/g, "\n")), sha(ga + close), "GA4 code differs");
  assert.equal((CS.match(/G-1HP8PP1ZDM/g) || []).length, 4); // config() + gtag.js URL + switched off when moving to or from an untracked page (link, Back)
});

test("the shop shell keeps its Meta Pixel and GA4", () => {
  for (const s of ['fbq("init", "1309398947938801")', 'fbq("track", "PageView")', META_SRC, 'gtag("config", "G-1HP8PP1ZDM")', GA_SRC]) {
    assert.equal(INDEX.split(s).length - 1, 1, s);
  }
});

test("running the scripts: CS pages set up GA4 only, shop pages GA4 and Meta", () => {
  for (const p of [...CS_KNOWN_PATHS, `${BASE_PATH}/nope`]) {
    const r = runTracker(CS, p);
    assert.deepEqual([r.fbq, r._fbq, r.scripts], ["undefined", "undefined", [GA_SRC]], p);
    assert.deepEqual(r.ga[1], ["config", "G-1HP8PP1ZDM"], p);
  }
  for (const p of ["/", "/product/x"]) {
    const r = runTracker(INDEX, p);
    assert.deepEqual([r.fbq, r.scripts], ["function", [GA_SRC, META_SRC]], p);
    assert.deepEqual(r.ga[1], ["config", "G-1HP8PP1ZDM"], p);
  }
});

// A React Router link keeps the current document, so a Pixel already loaded by the page the visitor
// comes from would go on reporting CS pages. The link into the CS site must load a new document.
test("the IT Services link to the CS site is a full page load", () => {
  const page = read("src/pages/ITServices.jsx");
  assert.match(page, /<Link to=\{isHindi \? o\.path\[1\] : o\.path\[0\]\} reloadDocument className/);
  assert.equal(IT_OTHER_SERVICES.find((o) => o.path[0] === BASE_PATH)?.key, "cs");
});

test("no other source file outside the CS module links to the CS site", () => {
  const src = new URL("../src/", import.meta.url);
  const files = fs.readdirSync(src, { recursive: true }).map((f) => String(f).replaceAll("\\", "/"))
    .filter((f) => /\.jsx?$/.test(f) && !f.startsWith("cs-geetika/"));
  const users = files.filter((f) => /["'`]\/cs-geetika-mittal|CS_GEETIKA_BASE_PATH/.test(fs.readFileSync(new URL(f, src), "utf8")));
  // App.jsx only hides shop widgets on this path. A new entry here must open the CS site with a full page load.
  assert.deepEqual(users.sort(), ["App.jsx", "config/itServices.js"]);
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
  // what was removed: the 4 replaced tags, the Google Fonts block (5 lines + noscript wrapper pieces) and the Meta Pixel
  const metaLines = new Set(lines(splitTracker(INDEX)[1]));
  for (const l of removed) {
    if (metaLines.has(l)) continue; // the Meta Pixel part of the tracker script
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
  assert.throws(() => buildCsShell(INDEX.replace("// Meta (Facebook) Pixel", "// Pixel")), /"Meta Pixel"/);
  assert.throws(() => buildCsShell(INDEX.replace("</body>", '<script>fbq("track", "Lead")</script></body>')), /Meta Pixel code survived/);
  assert.throws(() => buildCsShell(CS), /expected exactly 1 match/, "an already-built shell is not rewritten twice");
  assert.equal(CS_SHELL_REWRITES.length, 10);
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
test("built dist/cs-geetika.html: CS identity, no Meta Pixel, GA4 identical to the built index.html", { skip: !fs.existsSync(builtCs) && "dist/ not built" }, () => {
  const a = fs.readFileSync(builtIndex, "utf8"), b = fs.readFileSync(builtCs, "utf8");
  const [ga, , close] = splitTracker(a);
  assert.equal(trackerBlock(b).replace(/\r\n/g, "\n"), ga + close);
  assert.ok(!META.test(b) && META.test(a), "Pixel only in the shop shell");
  assert.ok(!/mittal\s+collections/i.test(b) && !/fonts\.g(oogleapis|static)\.com/.test(b));
  assert.ok(b.includes('/cs-geetika/manifest.json') && b.includes('content="CS Geetika Mittal"'));
  // every hashed asset the CS shell loads exists in dist/assets
  for (const [, file] of b.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)) {
    assert.ok(fs.existsSync(new URL(`../dist/assets/${file}`, import.meta.url)), `missing dist/assets/${file}`);
  }
});

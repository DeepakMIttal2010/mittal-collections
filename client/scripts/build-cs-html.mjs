// Build step: derive dist/cs-geetika.html from dist/index.html (same idea as build-home-html.mjs).
//
// The CS Geetika Mittal profile site is served from this domain, but its HTML shell must not
// carry the shop's identity: tab icon, install manifest, iOS home-screen title and the Google
// Fonts requests (the CS design uses system fonts). It must not load the shop's Meta Pixel either
// (owner decision 2026-12-28: CS visitors are not tracked by Meta). This script rewrites exactly
// those parts and leaves everything else, including the GA4 code, byte-for-byte untouched.
// Every rewrite must match exactly once or the build FAILS (a silent miss would leak shop branding).
//
// Used by: client/middleware.js (browsers) and client/api/render.js (bots) for /cs-geetika-mittal*.
// Tested by: scripts/build-cs-html.test.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "../dist");
const INDEX_PATH = path.join(DIST_DIR, "index.html");
const CS_PATH = path.join(DIST_DIR, "cs-geetika.html");

export const CS_ASSET_DIR = "/cs-geetika";
export const CS_NAME = "CS Geetika Mittal";

// [description, pattern, replacement]. Patterns tolerate whitespace/self-closing differences.
const REWRITES = [
  ["svg icon", /<link\s+rel="icon"\s+type="image\/svg\+xml"\s+href="\/favicon\.svg"\s*\/?>/g,
    `<link rel="icon" type="image/svg+xml" href="${CS_ASSET_DIR}/favicon.svg" />`],
  ["png icon", /<link\s+rel="icon"\s+type="image\/png"\s+href="\/favicon-32\.png"\s*\/?>/g,
    `<link rel="icon" type="image/png" href="${CS_ASSET_DIR}/favicon-32.png" />`],
  ["manifest", /<link\s+rel="manifest"\s+href="\/manifest\.json"\s*\/?>/g,
    `<link rel="manifest" href="${CS_ASSET_DIR}/manifest.json" />`],
  ["apple touch icon", /<link\s+rel="apple-touch-icon"\s+href="\/apple-touch-icon\.png"\s*\/?>/g,
    `<link rel="apple-touch-icon" href="${CS_ASSET_DIR}/apple-touch-icon.png" />`],
  ["apple web app title", /<meta\s+name="apple-mobile-web-app-title"\s+content="[^"]*"\s*\/?>/g,
    `<meta name="apple-mobile-web-app-title" content="${CS_NAME}" />`],
  // Google Fonts (CS uses system fonts): two preconnects, the preload-swap stylesheet, its noscript twin.
  ["fonts preconnect (googleapis)", /[ \t]*<link\s+rel="preconnect"\s+href="https:\/\/fonts\.googleapis\.com"\s*\/?>\s*\n?/g, ""],
  ["fonts preconnect (gstatic)", /[ \t]*<link\s+rel="preconnect"\s+href="https:\/\/fonts\.gstatic\.com"\s+crossorigin\s*\/?>\s*\n?/g, ""],
  ["fonts stylesheet preload", /[ \t]*<link\s+rel="preload"\s+as="style"\s+href="https:\/\/fonts\.googleapis\.com\/[^"]*"[^>]*>\s*\n?/g, ""],
  ["fonts noscript", /[ \t]*<noscript>\s*<link\s+rel="stylesheet"\s+href="https:\/\/fonts\.googleapis\.com\/[^"]*"\s*\/?>\s*<\/noscript>\s*\n?/g, ""],
  // Meta Pixel: from its own comment to the end of the "load" listener that adds fbevents.js.
  // The GA4 code above it, in the same inline script, is not part of the match.
  ["Meta Pixel", /\r?\n[ \t]*\/\/ Meta \(Facebook\) Pixel(?:(?!<\/script>)[\s\S])*?fbevents\.js";(?:(?!<\/script>)[\s\S])*?\n[ \t]*\}\);[ \t]*(?=\r?\n)/g, ""],
];

export { REWRITES as CS_SHELL_REWRITES };

export function buildCsShell(html) {
  let out = html;
  for (const [what, pattern, replacement] of REWRITES) {
    const matches = out.match(pattern) || [];
    if (matches.length !== 1) {
      throw new Error(`build-cs-html: expected exactly 1 match for "${what}" in index.html, found ${matches.length}`);
    }
    out = out.replace(pattern, replacement);
  }
  // Belt and braces: nothing of the shop identity, the font host or the Meta Pixel may survive in the CS shell.
  if (/fonts\.g(oogleapis|static)\.com/.test(out)) throw new Error("build-cs-html: Google Fonts reference survived");
  if (/mittal\s+collections/i.test(out)) throw new Error("build-cs-html: shop brand name survived in the CS shell");
  if (/fbq|fbevents|connect\.facebook|facebook\.com\/tr/i.test(out)) throw new Error("build-cs-html: Meta Pixel code survived in the CS shell");
  return out;
}

function main() {
  if (!fs.existsSync(INDEX_PATH)) {
    throw new Error(`build-cs-html: ${INDEX_PATH} not found (run vite build first)`);
  }
  fs.writeFileSync(CS_PATH, buildCsShell(fs.readFileSync(INDEX_PATH, "utf8")));
  console.log("build-cs-html: wrote dist/cs-geetika.html (CS icons, manifest and title; no Google Fonts, no Meta Pixel).");
}

// Only when run as the build step, not when the test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}

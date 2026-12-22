// "Back to top" button on the three service sections (IT Services, CS Geetika Mittal, Accounting).
// Each section has its OWN copy on purpose, so any of them can move to its own domain unchanged.
// Real-browser behaviour (appears after scrolling, click returns to the top, position) was checked
// separately in a browser; these tests lock the contract in source form.
//   node --test scripts/service-back-to-top.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const SECTIONS = [
  { name: "IT Services", file: "src/it-services/ItBackToTop.jsx", mainId: "it-main", comp: "ItBackToTop", layout: "src/it-services/ITLayout.jsx", cls: "it-back-to-top", bilingual: true },
  { name: "Accounting Services", file: "src/accounting-services/AcBackToTop.jsx", mainId: "acc-main", comp: "AcBackToTop", layout: "src/accounting-services/AccountingLayout.jsx", cls: "acc-back-to-top", bilingual: true },
  { name: "CS Geetika Mittal", file: "src/cs-geetika/CsBackToTop.jsx", mainId: "cs-main", comp: "CsBackToTop", layout: "src/cs-geetika/CsLayout.jsx", cls: "cs-back-to-top", bilingual: false },
];

for (const s of SECTIONS) {
  test(`${s.name}: the button appears after scrolling, scrolls smoothly to the top and stays accessible`, () => {
    const src = read(s.file);
    assert.match(src, /const SHOW_AFTER_PX = 400;/);
    assert.match(src, /window\.scrollY > SHOW_AFTER_PX/);
    assert.match(src, /addEventListener\("scroll", update, \{ passive: true \}\)/);
    assert.match(src, /removeEventListener\("scroll", update\)/, "listener is cleaned up");
    assert.match(src, /window\.scrollTo\(\{ top: 0, behavior: reduceMotion \? "auto" : "smooth" \}\)/);
    assert.match(src, /prefers-reduced-motion: reduce/);
    assert.match(src, /if \(!visible\) return null;/, "nothing is rendered near the top of the page");
    assert.match(src, /<button\b[^>]*\btype="button"/);
    assert.match(src, /aria-label=\{/);
    assert.match(src, /aria-hidden="true"/, "the arrow icon is decorative");
  });

  test(`${s.name}: a keyboard user keeps their place after the jump (focus goes to <main>, mouse users are untouched)`, () => {
    const src = read(s.file);
    assert.match(src, new RegExp(`const FOCUS_TARGET_ID = "${s.mainId}";`));
    assert.match(src, /ref=\{buttonRef\}/);
    assert.match(src, /matches\?\.\(":focus-visible"\)/, "only when the button was focused by keyboard");
    assert.match(src, /getElementById\(FOCUS_TARGET_ID\)\?\.focus\(\{ preventScroll: true \}\)/, "no second scroll jump");
    assert.doesNotMatch(src, /\btitle=/, "no native tooltip: aria-label is the single accessible name");
    const layout = read(s.layout);
    assert.match(layout, new RegExp(`<main id="${s.mainId}" tabIndex=\\{-1\\}`), "main is a programmatic focus target");
  });

  test(`${s.name}: fixed bottom-right, amber circle, white arrow, safe on phones`, () => {
    const src = read(s.file);
    for (const cls of ["fixed", "right-4", "sm:right-6", "z-50", "w-11", "h-11", "rounded-full", "bg-amber-600", "text-white", s.cls]) {
      assert.ok(src.includes(cls), `class ${cls}`);
    }
    assert.match(src, /env\(safe-area-inset-bottom\)/, "clears the iPhone home bar");
    assert.match(src, /stroke="currentColor"/, "arrow takes the button's white text colour");
  });

  test(`${s.name}: self-contained (imports only React; no shop code, no other section, no icon library)`, () => {
    const imports = [...read(s.file).matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]);
    assert.deepEqual(imports, ["react"]);
  });

  test(`${s.name}: mounted once inside its own layout with the right label`, () => {
    const layout = read(s.layout);
    assert.equal((layout.match(new RegExp(`<${s.comp}\\b`, "g")) || []).length, 1, "mounted exactly once");
    assert.match(layout, new RegExp(`import ${s.comp} from "\\./${s.comp}"`));
    if (s.bilingual) assert.match(layout, new RegExp(`<${s.comp} label=\\{t\\("Back to top", "[\\u0900-\\u097F ]+"\\)\\} />`), "English + Hindi label from the layout");
    else assert.match(layout, new RegExp(`<${s.comp} />`));
  });
}

test("each section has its own copy: no section imports another section's button, and the shop button is untouched", () => {
  for (const s of SECTIONS) {
    for (const other of SECTIONS.filter((o) => o !== s)) assert.ok(!read(s.layout).includes(other.comp), `${s.name} does not use ${other.comp}`);
    assert.doesNotMatch(read(s.file), /BackToTopButton|LanguageContext|react-icons|\.\.\//);
  }
  const shop = read("src/components/BackToTopButton.jsx");
  assert.match(shop, /bg-amber-500/, "the shop's own button keeps its original look");
  for (const s of SECTIONS) assert.ok(!shop.includes(s.comp));
});

test("the shop's floating button stays hidden on all three sections (no double buttons)", () => {
  const line = read("src/App.jsx").split("\n").find((l) => l.includes("<BackToTopButton />"));
  assert.ok(line.includes("!isCsSite") && line.includes("!isItServicesPage") && line.includes("!isAccountingServicesPage"));
});

test("white arrow on the amber button meets the 3:1 contrast for graphics (amber-600, not the lighter amber-500)", () => {
  const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const white = [255, 255, 255];
  const amber600 = [0xd9, 0x77, 0x06];
  const amber700 = [0xb4, 0x53, 0x09];
  const amber500 = [0xf5, 0x9e, 0x0b];
  assert.ok(ratio(white, amber600) >= 3, `amber-600 ${ratio(white, amber600).toFixed(2)}`);
  assert.ok(ratio(white, amber700) >= 3, "hover state");
  assert.ok(ratio(white, amber500) < 3, "the shop's amber-500 would not pass, which is why the new buttons use amber-600");
  for (const s of SECTIONS) assert.ok(read(s.file).includes("hover:bg-amber-700"));
});

test("no section has another floating widget at the bottom right that this button could cover", () => {
  for (const s of SECTIONS) {
    const layout = read(s.layout);
    assert.doesNotMatch(layout, /\bfixed\b/, `${s.name} layout has no other fixed element`);
    assert.doesNotMatch(layout, /WhatsAppButton|CompareBar|float-above-buybar/);
  }
});

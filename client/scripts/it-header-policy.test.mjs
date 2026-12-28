// IT Services two-tier header + IT privacy policy inside the IT layout (source-level contract).
//   node --test scripts/it-header-policy.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { IT_PRIVACY_POLICY_PATH } from "../src/config/itPaths.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const layout = read("src/it-services/ITLayout.jsx");
const page = read("src/pages/ITServices.jsx");
const policy = read("src/it-services/ItPrivacyPolicy.jsx");
const app = read("src/App.jsx");

test("six navigation links, bilingual, each to a section that exists on the page", () => {
  const items = [...layout.matchAll(/\{ id: "([^"]+)", en: "([^"]+)", hi: "([^"]+)" \}/g)];
  assert.deepEqual(items.map((m) => [m[2], m[1]]), [
    ["Services", "services-h"], ["Technology", "tech-h"], ["How We Work", "process-h"],
    ["Our Work", "work-h"], ["FAQ", "faq-h"], ["Contact", "enquiry"],
  ]);
  for (const [, id, en, hi] of items) {
    assert.ok(page.includes(`id="${id}"`), id);
    assert.match(hi, /[\u0900-\u097F]/, en);
  }
  assert.match(page, /id="work-h"[^>]*>\{pick\(\.\.\.IT_HEADINGS\.work\)\}/, "Our Work is the projects section");
});

test("mobile menu: labelled disclosure; Escape closes it and returns focus to the button", () => {
  assert.match(layout, /aria-expanded=\{menuOpen\}/);
  assert.match(layout, /aria-controls="it-mobile-menu"/);
  assert.match(layout, /e\.key !== "Escape"[\s\S]*menuBtnRef\.current\?\.focus\(\)/);
  assert.match(layout, /const goTo = [\s\S]*?setOpenPath\(null\)/, "choosing a link closes it");
});

test("only the IT policy moves to the IT layout; every other policy keeps the shop route", () => {
  assert.equal(IT_PRIVACY_POLICY_PATH, "/policies/it-services-privacy-policy");
  assert.match(read("src/it-services/index.jsx"), /<Route path=\{IT_PRIVACY_POLICY_PATH\} element=\{<ItPrivacyPolicy \/>\} \/>/);
  assert.match(read("src/routes/AppRoutes.jsx"), /<Route path="\/policies\/:slug" element=\{<PolicyPage \/>\} \/>/);
});

test("policy text comes from the CMS, same metadata as the generic policy page", () => {
  assert.match(policy, /getPageBySlug\(SLUG\)/);
  const seo = /title=\{\w+\}\s+description=\{truncateAtWordBoundary\(\w+\)\}\s+url=/;
  assert.match(policy, seo);
  assert.match(read("src/pages/PolicyPage.jsx"), seo);
  assert.doesNotMatch(policy, /dangerouslySetInnerHTML/);
});

test("shop floating widgets are off on the IT policy; visit tracking is unchanged there", () => {
  const line = (w) => app.split("\n").find((l) => l.includes(`<${w} />`));
  for (const w of ["BackToTopButton", "WhatsAppButton", "CompareBar"]) assert.ok(line(w).includes("!isItPolicyPage"), w);
  assert.ok(!line("VisitTracker").includes("isItPolicyPage"));
  assert.doesNotMatch(app, /config\/itServices"/, "the IT config stays out of the shop main bundle");
});

test("wordmark and IT SERVICES label scroll to the top of the IT page", () => {
  const src = fs.readFileSync(new URL("../src/it-services/ITLayout.jsx", import.meta.url), "utf8");
  assert.equal(src.match(/<Link to=\{home\} onClick=\{goTop\}/g)?.length, 2);
  assert.match(src, /window\.scrollTo\(\{ top: 0/);
});

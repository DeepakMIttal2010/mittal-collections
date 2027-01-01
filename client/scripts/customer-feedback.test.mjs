// The customer feedback form (/review, /hi/review) and its privacy notice.
//   node --test scripts/customer-feedback.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  FEEDBACK_ABOUT,
  FEEDBACK_CONSENT,
  FEEDBACK_INTRO,
  FEEDBACK_PUBLISH_CONSENT,
  FEEDBACK_WORDING_VERSION,
  NOTICE,
  buildFeedback,
  findProblems,
  noticeIsComplete,
  wordingIsFinal,
} from "../src/config/customerFeedback.js";
import { REVIEW_NOTICE_PATH, isFeedbackPath } from "../src/utils/languageFromPath.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const good = { about: "comforter", rating: 4, content: "Nice", name: "Asha", location: "", mobile: "", agree: true, publish: false };
const context = { requestId: "id-1", language: "hi" };

test("the wording version is the server's and final, and a draft version would close everything", () => {
  const server = read("../../server/utils/customerReviewConsent.js").match(/CONSENT_VERSION = "([^"]+)"/)[1];
  assert.equal(FEEDBACK_WORDING_VERSION, server);
  assert.equal(wordingIsFinal(), true);
  assert.equal(wordingIsFinal("2026-12-draft"), false);
});

test("a notice with unconfirmed details can never be final, even with a final version", () => {
  const FINAL = "2027-01-v1";
  // Every detail is confirmed today.
  assert.equal(noticeIsComplete(), true);
  assert.equal(wordingIsFinal(FINAL), true);

  // One gap in one language is enough, wherever it is and however it is written.
  for (const lang of ["en", "hi"]) {
    for (const gap of ["[to be confirmed]", "[पुष्टि बाकी]", "[TBC]", "[ ]"]) {
      for (const put of [
        (n) => (n.intro += gap),
        (n) => (n.sections.at(-1).text += gap),
        (n) => (n.sections.find((s) => s.points).points[0] += gap),
      ]) {
        const notice = structuredClone(NOTICE);
        put(notice[lang]);
        assert.equal(noticeIsComplete(notice), false, `${lang} ${gap}`);
        assert.equal(wordingIsFinal(FINAL, notice), false, `${lang} ${gap}`);
      }
    }
  }
});

test("the notice names every service that handles feedback, and the backup that is not deleted automatically", () => {
  for (const lang of ["en", "hi"]) {
    const text = JSON.stringify(NOTICE[lang]);
    for (const name of ["Render", "MongoDB Atlas", "GitHub", "Vercel", "Sentry", "Zoho Mail"]) assert.ok(text.includes(name), `${lang} ${name}`);
    assert.match(text, /not deleted automatically|अपने-आप नहीं हटता/, lang);
  }
});

test("the notice has the grievance details and backup periods the owner confirmed", () => {
  for (const [lang, details, github, laptop] of [
    ["en", ["Geetika Mittal", "within 48 hours", "within one month"], /GitHub.*90 days/, /laptop.*90 days/],
    ["hi", ["गीतिका मित्तल", "48 घंटे", "एक महीने"], /GitHub.*90 दिन/, /लैपटॉप.*90 दिन/],
  ]) {
    assert.ok(NOTICE[lang].intro.includes(details[0]), lang);
    const complaints = NOTICE[lang].sections.at(-1).text;
    for (const d of [...details, "info@mittalcollections.com", "+91-9971678662"]) assert.ok(complaints.includes(d), `${lang} ${d}`);
    const periods = NOTICE[lang].sections.flatMap((s) => s.points || []);
    for (const p of [github, laptop]) assert.ok(periods.some((x) => p.test(x)), `${lang} ${p}`);
  }
});

test("only what is about, stars, words and agreement are needed", () => {
  assert.deepEqual(findProblems(good), []);
  assert.deepEqual(findProblems({ ...good, name: "" }), []);
  assert.deepEqual(
    findProblems({ about: "", rating: 0, content: "  ", name: "", location: "", mobile: "123", agree: false }),
    ["about", "rating", "content", "mobile", "agree"],
  );
  for (const mobile of ["9876543210", "+91 98765 43210", "09876543210"]) assert.deepEqual(findProblems({ ...good, mobile }), [], mobile);
  assert.deepEqual(findProblems({ ...good, location: "नई दिल्ली" }), []);
  for (const location of ["Ghaziabad 201012", "९८७६५४३२१०"]) assert.deepEqual(findProblems({ ...good, location }), ["location"], location);
});

test("a mobile number means a reply is wanted; permission to publish is only the customer's own tick", () => {
  const without = buildFeedback(good, context);
  assert.deepEqual([without.wantsReply, without.mobile, without.publishConsent], [false, "", false]);
  const withNumber = buildFeedback({ ...good, mobile: " 9876543210 " }, context);
  assert.deepEqual([withNumber.wantsReply, withNumber.mobile, withNumber.publishConsent], [true, "9876543210", false]);
  assert.deepEqual([without.type, without.topics, without.language, without.detailsConsent], ["product", ["comforters", "blankets-quilts"], "hi", true]);
  for (const [publish, sent] of [[true, true], [false, false], [undefined, false], ["true", false]]) {
    assert.equal(buildFeedback({ ...good, publish }, context).publishConsent, sent, String(publish));
  }
  for (const key of ["email", "orderNumber"]) assert.equal(key in without, false, key);
});

test("the notice says the same in both languages, and names the periods the server uses", () => {
  const shape = (n) => n.sections.map((s) => [Boolean(s.text), s.points?.length]);
  assert.deepEqual(shape(NOTICE.en), shape(NOTICE.hi));
  const days = read("../../server/utils/customerReviewConfig.js").match(/generalDays: (\d+), closedDays: (\d+), customerRequestDays: (\d+)/).slice(1);
  assert.deepEqual(days, ["365", "90", "30"]);
  for (const lang of ["en", "hi"]) {
    const text = JSON.stringify(NOTICE[lang]);
    for (const n of [/12 (months|महीने)/, /90 (days|दिन)/, /30 (days|दिन)/]) assert.match(text, n, lang);
    assert.ok(FEEDBACK_CONSENT[lang].includes("18"));
    for (const word of { en: ["name", "location", "mobile number", "reply", "spam"], hi: ["नाम", "लोकेशन", "मोबाइल नंबर", "जवाब", "स्पैम"] }[lang])
      assert.ok(FEEDBACK_CONSENT[lang].includes(word), `${lang} ${word}`);
  }
});

test("the publish consent names all that may be shown, the approval, and that the mobile number is not", () => {
  const words = { en: ["review", "star rating", "name", "location", "admin approval", "mobile number will not be shown", "removed"], hi: ["समीक्षा", "स्टार रेटिंग", "नाम", "लोकेशन", "एडमिन की मंज़ूरी", "मोबाइल नंबर नहीं दिखाया जाएगा", "हटाने"] };
  for (const lang of ["en", "hi"]) {
    for (const word of words[lang]) assert.ok(FEEDBACK_PUBLISH_CONSENT[lang].includes(word), `${lang} ${word}`);
    // The old promise must be gone everywhere.
    assert.doesNotMatch(JSON.stringify([NOTICE[lang], FEEDBACK_INTRO[lang]]), /do not show it on our website|stays private|वेबसाइट पर नहीं दिखाते/, lang);
    assert.match(JSON.stringify(NOTICE[lang]), lang === "en" ? /never publish your mobile number/ : /मोबाइल नंबर कभी प्रकाशित नहीं करते/);
  }
});

test("every choice has both languages and its own key", () => {
  assert.equal(new Set(FEEDBACK_ABOUT.map((a) => a.key)).size, 4);
  for (const a of FEEDBACK_ABOUT) assert.ok(a.en && a.hi && a.type, a.key);
});

test("the form and notice addresses are private: no visit record, no popup", () => {
  for (const p of ["/review", "/hi/review", "/review/", "/Review", REVIEW_NOTICE_PATH]) assert.equal(isFeedbackPath(p), true, p);
  for (const p of ["/", "/reviews", "/review/x", "/admin/customer-reviews", "/policies/privacy-policy", undefined]) assert.equal(isFeedbackPath(p), false, String(p));
  for (const f of ["VisitTracker", "WelcomeBenefitsPopup"]) assert.match(read(`../src/components/${f}.jsx`), /isFeedbackPath\(pathname\)/, f);
});

test("not in the sitemap and not linked from the site while it is closed", () => {
  assert.doesNotMatch(read("../api/sitemap.js"), /\/review["`]|review-privacy-notice/);
  for (const f of ["Footer/Footer", "Header/Header", "BottomNav/BottomNav"]) assert.doesNotMatch(read(`../src/components/${f}.jsx`), /["`/]review["`]/, f);
});

test("link previews get a real title, are not indexed and need no API", async () => {
  process.env.VITE_API_URL = "https://api.test";
  const { default: handler } = await import("../api/render.js");
  const shell = read("../index.html");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/index.html")) return { ok: true, status: 200, text: async () => shell };
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    for (const [path, title, lang] of [
      ["/review", "Share your feedback", "en"],
      ["/hi/review", "अपना फ़ीडबैक दें", "hi"],
      [REVIEW_NOTICE_PATH, "Review Privacy Notice", "en"],
    ]) {
      let status = 200;
      let body = "";
      const res = { setHeader() {}, status(c) { status = c; return res; }, send(b) { body = b; }, redirect() {} };
      await handler({ query: { path }, headers: { "user-agent": "WhatsApp/2.23", host: "www.mittalcollections.com" } }, res);
      assert.equal(status, 200, path);
      assert.ok(body.includes(`<title>${title} | Mittal Collections</title>`), path);
      assert.match(body, /<meta name="robots" content="noindex/, path);
      assert.match(body, new RegExp(`<html lang="${lang}"`), path);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

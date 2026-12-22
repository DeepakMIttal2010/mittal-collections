// IT Services + Accounting Services: softened support wording, neutral FAQ answers
// (no invented business terms) and a WhatsApp CTA directly under each FAQ.
//   node --test scripts/faq-whatsapp-cta.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const it = await import("../src/config/itServices.js");
const ac = await import("../src/config/accountingServices.js");
const find = (faqs, re) => faqs.find((f) => re.test(f[0]));

test("IT: support-after-launch answer no longer promises ongoing availability", () => {
  const f = find(it.IT_FAQS, /support after launch/i);
  assert.ok(f, "support FAQ still exists");
  assert.equal(f[2], "Post-launch support and any additional changes can be discussed and agreed upon separately for each project.");
  assert.equal(f[3], "वेबसाइट लॉन्च होने के बाद सहायता और अतिरिक्त बदलाव की शर्तें प्रत्येक प्रोजेक्ट के अनुसार अलग से तय की जाएँगी।");
  assert.ok(!JSON.stringify(it.IT_FAQS).includes("stay available"));
});

test("IT: neutral timeline, requirements and payment answers (no invented terms)", () => {
  const expect = [
    [/how long/i, "Timeline depends on the project scope and requirements. It will be discussed before work begins."],
    [/what do you need to start/i, "Initial requirements and project details will be discussed before work begins."],
    [/how does payment work/i, "Payment terms and milestones will be agreed upon separately for each project."],
  ];
  for (const [re, answer] of expect) {
    const f = find(it.IT_FAQS, re);
    assert.ok(f, `FAQ ${re}`);
    assert.equal(f[2], answer);
    assert.match(f[1] + f[3], /[\u0900-\u097F]/, "Hindi pair present");
    assert.equal(f.length, 4);
  }
  assert.equal(find(it.IT_FAQS, /what do you need to start/i)[1], "काम शुरू करने के लिए आपको हमसे कौन-सी जानकारी चाहिए?");
  // no concrete numbers promised (days/weeks/percent/rupees) in the new answers
  for (const re of [/how long/i, /what do you need to start/i, /how does payment work/i]) assert.ok(!/\d/.test(find(it.IT_FAQS, re)[2]));
});

test("Accounting: documents and engagement-model answers are neutral", () => {
  const docs = find(ac.AC_FAQS, /documents or permissions/i);
  assert.ok(docs);
  assert.equal(docs[2], "Requirements will depend on the accounting work agreed upon. Please do not send bills or sensitive documents through the website enquiry form.");
  const model = find(ac.AC_FAQS, /monthly or per-project/i);
  assert.ok(model);
  assert.equal(model[2], "The engagement can be discussed based on the scope and nature of the work.");
  for (const f of [docs, model]) { assert.equal(f.length, 4); assert.match(f[1] + f[3], /[\u0900-\u097F]/); }
});

test("FAQ lists have unique questions and the expected size", () => {
  for (const list of [it.IT_FAQS, ac.AC_FAQS]) assert.equal(new Set(list.map((f) => f[0])).size, list.length);
  assert.equal(it.IT_FAQS.length, 10); // 9 + "Which technologies do you work with?" (IT redesign)
  assert.equal(ac.AC_FAQS.length, 8);
});

const CTA_EN = "Still have questions? Chat with us on WhatsApp.";
const CTA_HI = "अभी भी कोई सवाल है? WhatsApp पर हमसे बात करें।";

for (const [name, file, faqMap, enquiryId] of [
  ["IT Services", "src/pages/ITServices.jsx", "IT_FAQS.map", 'id="enquiry"'],
  ["Accounting", "src/pages/AccountingServices.jsx", "AC_FAQS.map", 'id="enquiry"'],
]) {
  test(`${name}: WhatsApp CTA sits directly under the FAQ and before the enquiry form`, () => {
    const page = read(file);
    const faqAt = page.indexOf(faqMap);
    const ctaAt = page.indexOf(CTA_EN);
    const enqAt = page.indexOf(enquiryId);
    assert.ok(faqAt > 0 && ctaAt > faqAt && ctaAt < enqAt, "FAQ -> CTA -> enquiry order");
    assert.ok(page.includes(CTA_HI), "Hindi CTA");
    const afterCta = page.slice(ctaAt, ctaAt + 400);
    assert.ok(afterCta.includes("{whatsappCta}"), "reuses the module's own WhatsApp button");
    assert.ok(page.includes(enquiryId) && page.includes("<form"), "enquiry form and its CTA stay");
    assert.ok(!/9711208074|9971678662/.test(page), "number stays in config/settings, never in the page");
  });
}

test("module WhatsApp lines stay separate and no other module gets the CTA", () => {
  assert.ok(read("src/pages/ITServices.jsx").includes("buildItWhatsAppUrl"));
  assert.ok(read("src/pages/AccountingServices.jsx").includes("buildAcWhatsAppUrl"));
  for (const f of ["src/cs-geetika/content.js", "src/cs-geetika/CsHome.jsx", "src/pages/business/BusinessHome.jsx", "src/pages/business/BusinessContact.jsx", "src/pages/Home.jsx", "src/components/Faq/Faq.jsx", "src/components/WhatsAppButton.jsx"]) {
    assert.ok(!read(f).includes("Still have questions"), `${f} must not get the CTA`);
  }
});

test("generated WhatsApp URLs: right number and module-specific pre-filled message", () => {
  const parse = (url) => {
    const u = new URL(url);
    return { host: u.host, number: u.pathname.slice(1), text: u.searchParams.get("text") };
  };
  const itUrl = parse(it.buildItWhatsAppUrl());
  assert.equal(itUrl.host, "wa.me");
  assert.equal(itUrl.number, "919711208074");
  assert.equal(itUrl.text, it.IT_WHATSAPP_MESSAGE);
  assert.match(itUrl.text, /IT Services/);

  const acUrl = parse(ac.buildAcWhatsAppUrl());
  assert.equal(acUrl.host, "wa.me");
  assert.equal(acUrl.number, "919711208074", "Accounting reuses the approved business line by design");
  assert.equal(acUrl.text, ac.AC_WHATSAPP_MESSAGE);
  assert.match(acUrl.text, /Accounting/);
  assert.doesNotMatch(acUrl.text, /IT Services/);

  assert.notEqual(itUrl.text, acUrl.text, "each module sends its own message");
  // never the shop line or the CS Geetika line
  for (const u of [itUrl, acUrl]) assert.ok(!["919971678662"].includes(u.number));
  // the message survives encoding round trip (no truncated or double-encoded text)
  for (const u of [it.buildItWhatsAppUrl(), ac.buildAcWhatsAppUrl()]) assert.ok(!/%25[0-9A-F]{2}/.test(u), "no double encoding");
});

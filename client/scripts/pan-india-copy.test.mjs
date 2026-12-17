// PAN-India copy (2026-12-17, owner-approved wording v3): visitors from anywhere in India are
// invited to BROWSE ("Browse / Explore", not "Shop"); delivery stays limited to eligible
// Uttar Pradesh PIN codes and the copy says so. Orders are unchanged (server gate #364), so
// nothing here promises delivery outside UP. delivery-claims.test.mjs separately guards
// against forbidden claims and keeps the approved 24-hour sentences word for word.
//   node --test scripts/pan-india-copy.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ROOT = new URL("../../", import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), "utf8").replace(/\r\n/g, "\n");

const OUTSIDE_UP_EN =
  "Outside Uttar Pradesh? Check your PIN code on any product page and ask us on WhatsApp. A WhatsApp enquiry does not confirm delivery.";
const OUTSIDE_UP_HI =
  "उत्तर प्रदेश से बाहर हैं? किसी भी प्रोडक्ट पेज पर अपना PIN code जाँचें और WhatsApp पर हमसे पूछें। WhatsApp पर पूछताछ करने से डिलीवरी की पुष्टि नहीं होती।";

const FAQ_Q_EN = "Do you deliver outside Uttar Pradesh?";
const FAQ_A_EN =
  "Not yet. Orders are currently accepted only for eligible Uttar Pradesh PIN codes. You can browse our collection from anywhere in India.";
const FAQ_Q_HI = "क्या आप उत्तर प्रदेश के बाहर डिलीवरी करते हैं?";
const FAQ_A_HI =
  "अभी नहीं। फिलहाल केवल उत्तर प्रदेश के योग्य PIN codes पर ही ऑर्डर स्वीकार किए जाते हैं। आप भारत में कहीं से भी हमारा कलेक्शन देख सकते हैं।";

const includesAll = (file, source, phrases) => {
  for (const phrase of phrases) assert.ok(source.includes(phrase), `${file} missing: ${phrase}`);
};

test("P1 homepage strip (non-Ghaziabad): short mobile text, full text from sm up, old heading gone", () => {
  const strip = read("client/src/components/DeliveryOfferBanner.jsx");
  includesAll("DeliveryOfferBanner.jsx", strip, [
    // mobile (below sm): one short line (36px, like the old strip) that still says delivery is UP-only
    "Browse anywhere · Delivery in UP",
    "भारत में कहीं से भी देखें · डिलीवरी: UP",
    // sm and up
    "Browse our collection from anywhere in India",
    "— delivery currently to eligible Uttar Pradesh PIN codes.",
    "भारत में कहीं से भी हमारा कलेक्शन देखें",
    "— फिलहाल डिलीवरी उत्तर प्रदेश के योग्य PIN codes पर उपलब्ध है।",
  ]);
  assert.ok(!strip.includes("Delivery in Uttar Pradesh"));
  assert.ok(!strip.includes("उत्तर प्रदेश में डिलीवरी"));
  // the Ghaziabad branch is untouched
  assert.ok(strip.includes('"FAST DELIVERY within 24 Hours", "24 घंटे में तेज़ डिलीवरी"'));
});

test("P2 footer: browse heading, 'Outside UP?' line after the approved 24-hour wording", () => {
  const footer = read("client/src/components/Footer/Footer.jsx");
  includesAll("Footer.jsx", footer, [
    '"Browse from Anywhere in India", "भारत में कहीं से भी कलेक्शन देखें"',
    OUTSIDE_UP_EN,
    OUTSIDE_UP_HI,
  ]);
  assert.ok(!footer.includes('"Delivery in Uttar Pradesh"'));
  assert.ok(!footer.includes('"उत्तर प्रदेश में डिलीवरी"'));
  // the line comes after the 24-hour sentences, which stay as they were
  assert.ok(footer.indexOf(OUTSIDE_UP_EN) > footer.indexOf("Orders confirmed later in the day may be delivered the following day."));
});

test("P3 Why Choose Us card: browse title, delivery limit and PIN check stay in the text", () => {
  const card = read("client/src/components/WhyChooseUs/WhyChooseUs.jsx");
  includesAll("WhyChooseUs.jsx", card, [
    'title: "Browse from Anywhere in India"',
    'titleHi: "भारत में कहीं से भी कलेक्शन देखें"',
    "Browse the full collection from anywhere. Delivery is currently to eligible Uttar Pradesh PIN codes — check your PIN code before ordering. 24-hour delivery in selected Ghaziabad PIN codes, subject to product availability.",
    "पूरा कलेक्शन कहीं से भी देखें। डिलीवरी फिलहाल उत्तर प्रदेश के योग्य PIN codes पर उपलब्ध है — ऑर्डर करने से पहले अपना PIN code जाँचें। गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे के अंदर डिलीवरी, उत्पाद की उपलब्धता के अनुसार।",
  ]);
  assert.ok(!card.includes("Delivery in Uttar Pradesh"));
});

test("P4 FAQ: new 'outside UP' question right after the delivery-time one; its answer gets the WhatsApp line", () => {
  const faq = read("client/src/components/Faq/Faq.jsx");
  includesAll("Faq.jsx", faq, [FAQ_Q_EN, FAQ_A_EN, FAQ_Q_HI, FAQ_A_HI, OUTSIDE_UP_EN, OUTSIDE_UP_HI]);
  const delivery = faq.indexOf('t("How long does delivery take?"');
  const outside = faq.indexOf(FAQ_Q_EN);
  const next = faq.indexOf("Do I earn rewards on my purchase?");
  assert.ok(delivery > -1 && delivery < outside && outside < next, "new question must sit between delivery time and rewards");
});

test("P4/P6 bot FAQ JSON-LD mirrors the new question and answers in the same order", () => {
  const render = read("client/api/render.js");
  const start = render.indexOf("const faqJsonLd = {");
  const block = render.slice(start, render.indexOf("};", start));
  includesAll("render.js FAQ JSON-LD", block, [FAQ_Q_EN, FAQ_A_EN, OUTSIDE_UP_EN]);
  assert.ok(block.indexOf("How long does delivery take?") < block.indexOf(FAQ_Q_EN));
  assert.ok(block.indexOf(FAQ_Q_EN) < block.indexOf("Do I earn rewards on my purchase?"));
});

test("P5/P6 homepage meta: same new wording in the React page and the bot HTML; old UP-first wording gone", () => {
  const home = read("client/src/pages/Home.jsx");
  const render = read("client/api/render.js");
  const en =
    "Explore bedsheets, comforters, blankets and curtains online at Mittal Collections. 7-day returns on eligible products. Delivery to eligible Uttar Pradesh PIN codes; 24-hour delivery in selected Ghaziabad PIN codes.";
  const hi =
    "Mittal Collections पर बेडशीट, कम्फर्टर, कंबल और पर्दों का कलेक्शन देखें। योग्य प्रोडक्ट्स पर 7 दिनों के भीतर रिटर्न। उत्तर प्रदेश के योग्य PIN codes पर डिलीवरी; गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी।";
  for (const [file, source] of [["Home.jsx", home], ["render.js", render]]) {
    includesAll(file, source, [en, hi]);
    assert.ok(!source.includes("UP delivery to eligible PINs"), `${file} still has the old meta`);
  }
});

test("P7 llms.txt: browse line, more categories, WhatsApp enquiry line; no 'customers across India'", () => {
  const llms = read("client/public/llms.txt");
  includesAll("llms.txt", llms, [
    "Customers can browse our collection from anywhere in India.",
    "comforters",
    "blankets",
    "Outside Uttar Pradesh, customers can enquire on WhatsApp; an enquiry does not confirm delivery.",
    "Delivery is currently available only to eligible PIN codes in Uttar Pradesh",
  ]);
  assert.ok(!/customers across india/i.test(llms));
});

test("P8 gifting guide: browse-from-anywhere lead; the bot copy equals the React copy", () => {
  const guide = read("client/src/data/giftingGuide.js");
  const render = read("client/api/render.js");
  const en =
    "You can browse from anywhere in India. Delivery is currently available to eligible PIN codes in Uttar Pradesh — check your PIN code before ordering. For bulk or corporate gifting enquiries, contact us on WhatsApp.";
  const hi =
    "आप भारत में कहीं से भी कलेक्शन देख सकते हैं। डिलीवरी फ़िलहाल उत्तर प्रदेश के योग्य PIN कोड पर उपलब्ध है — ऑर्डर करने से पहले अपना PIN कोड ज़रूर जांचें। बल्क या कॉर्पोरेट गिफ्टिंग से जुड़ी पूछताछ के लिए हमसे WhatsApp पर संपर्क करें।";
  includesAll("giftingGuide.js", guide, [en, hi]);
  includesAll("render.js", render, [en]);
});

test("the Snake coupon delivery disclaimer is NOT softened", () => {
  const snake = read("client/src/game/snakeCoupon.js");
  includesAll("snakeCoupon.js", snake, [
    "फिलहाल डिलीवरी केवल उत्तर प्रदेश के चुनिंदा PIN codes पर उपलब्ध है।",
    "Delivery is currently available only to eligible PIN codes in Uttar Pradesh.",
  ]);
});

test("nothing promises delivery outside UP in the changed copy (no PAN-India / 'across India' delivery wording)", () => {
  const files = [
    "client/src/components/DeliveryOfferBanner.jsx",
    "client/src/components/Footer/Footer.jsx",
    "client/src/components/WhyChooseUs/WhyChooseUs.jsx",
    "client/src/components/Faq/Faq.jsx",
    "client/public/llms.txt",
    "client/src/data/giftingGuide.js",
  ];
  for (const file of files) {
    const text = read(file);
    assert.ok(!/pan[- ]?india/i.test(text), `${file}: PAN-India wording`);
    assert.ok(!/deliver(?:s|y|ing)?\s+(?:anywhere\s+in|across|all\s+over|throughout)\s+india/i.test(text), `${file}: delivery across India`);
    assert.ok(!/पूरे\s+भारत\s+में\s+डिलीवरी/.test(text), `${file}: पूरे भारत में डिलीवरी`);
  }
});

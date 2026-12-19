// IT Services section (/it-services, /hi/it-services).
//
// This is a SEPARATE WhatsApp line from the shop's. The shop number lives in
// the admin site settings (settingsService) and drives WhatsAppButton.jsx;
// nothing here reads or writes it, and nothing in the shop reads this file.
// Change the IT number in this one place only.
export const IT_WHATSAPP_NUMBER = "919711208074"; // +91 9711208074

export const IT_WHATSAPP_MESSAGE =
  "Hello Mittal Collections, I am interested in your IT Services. Please share more details about your services and pricing.";

export const buildItWhatsAppUrl = (message = IT_WHATSAPP_MESSAGE) =>
  `https://wa.me/${IT_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;

// Enquiries reuse the existing POST /api/contact (name, email, mobile,
// subject, message). The IT-specific fields are folded into `message`, and
// the subject marks them so they are easy to tell apart in the admin inbox.
export const IT_ENQUIRY_SUBJECT = "IT Services Enquiry";

export const buildEnquiryPayload = ({ name, businessName, mobile, email, service, budget, details }) => ({
  name: String(name || "").trim(),
  email: String(email || "").trim(),
  mobile: String(mobile || "").trim(),
  subject: IT_ENQUIRY_SUBJECT,
  message: [
    `Business: ${String(businessName || "").trim() || "-"}`,
    `Service: ${service || "-"}`,
    `Budget: ${budget || "Not specified"}`,
    "",
    String(details || "").trim(),
  ].join("\n"),
});

// Only services that are actually delivered. `en`/`hi` pairs feed t().
export const IT_SERVICES = [
  {
    key: "website",
    title: ["Business Website Development", "बिज़नेस वेबसाइट डेवलपमेंट"],
    points: [
      ["Business, shop and company websites", "बिज़नेस, दुकान और कंपनी की वेबसाइट"],
      ["Portfolio websites", "पोर्टफोलियो वेबसाइट"],
      ["Professional landing pages", "प्रोफेशनल लैंडिंग पेज"],
    ],
  },
  {
    key: "ecommerce",
    title: ["E-commerce Website Development", "ई-कॉमर्स वेबसाइट डेवलपमेंट"],
    points: [
      ["Online shopping websites", "ऑनलाइन शॉपिंग वेबसाइट"],
      ["Product catalogue and inventory management", "प्रोडक्ट कैटलॉग और इन्वेंटरी मैनेजमेंट"],
      ["Order management and payment integration", "ऑर्डर मैनेजमेंट और पेमेंट इंटीग्रेशन"],
      ["Admin dashboards", "एडमिन डैशबोर्ड"],
    ],
  },
  {
    key: "seo",
    title: ["SEO & Google Business", "SEO और Google Business"],
    points: [
      ["Technical SEO", "टेक्निकल SEO"],
      ["Google Search Console setup", "Google Search Console सेटअप"],
      ["Sitemap and indexing", "साइटमैप और इंडेक्सिंग"],
      ["Google Business Profile setup", "Google Business Profile सेटअप"],
      ["Website performance optimization", "वेबसाइट परफॉर्मेंस ऑप्टिमाइज़ेशन"],
    ],
  },
  {
    key: "software",
    title: ["Custom Software & Admin Tools", "कस्टम सॉफ्टवेयर और एडमिन टूल्स"],
    points: [
      ["Business management software", "बिज़नेस मैनेजमेंट सॉफ्टवेयर"],
      ["Billing and inventory systems", "बिलिंग और इन्वेंटरी सिस्टम"],
      ["Custom dashboards and reports", "कस्टम डैशबोर्ड और रिपोर्ट"],
      ["Approval workflow systems", "अप्रूवल वर्कफ़्लो सिस्टम"],
      ["Business process automation", "बिज़नेस प्रोसेस ऑटोमेशन"],
    ],
  },
];

// ---- Landing-page copy (single source for the React page and the bot HTML) ----
export const IT_TITLE = {
  en: "IT Services — Websites, E-commerce, SEO & Custom Software",
  hi: "IT सर्विसेज़ — वेबसाइट, ई-कॉमर्स, SEO और कस्टम सॉफ्टवेयर",
};
export const IT_DESCRIPTION = {
  en: "Mittal Collections IT Services: business websites, e-commerce stores, SEO & Google Business setup and custom software for small businesses, retailers and startups across India.",
  hi: "मित्तल कलेक्शंस IT सर्विसेज़: छोटे बिज़नेस, रिटेलर और स्टार्टअप के लिए बिज़नेस वेबसाइट, ई-कॉमर्स स्टोर, SEO और Google Business सेटअप और कस्टम सॉफ्टवेयर — पूरे भारत में।",
};

export const IT_STEPS = [
  ["Understand", "आपकी ज़रूरत समझना", "We listen to your business, customers and goals.", "हम आपका बिज़नेस, ग्राहक और लक्ष्य समझते हैं।"],
  ["Plan & design", "प्लान और डिज़ाइन", "You get a clear scope, timeline and quote before work starts.", "काम शुरू होने से पहले स्कोप, समय और कोटेशन साफ़ मिलता है।"],
  ["Build", "डेवलपमेंट", "We build it and show you progress on the way.", "हम बनाते हैं और बीच-बीच में काम दिखाते हैं।"],
  ["Launch", "लॉन्च", "Testing, go-live, and Google setup where needed.", "टेस्टिंग, लाइव करना और ज़रूरत हो तो Google सेटअप।"],
  ["Support", "सपोर्ट", "Help after launch so you are never left alone.", "लॉन्च के बाद भी मदद, ताकि आप अकेले न रहें।"],
];

export const IT_WHY = [
  ["We run our own live online store", "हम खुद एक लाइव ऑनलाइन स्टोर चलाते हैं", "mittalcollections.com is built and maintained by us, so we know real business problems first-hand.", "mittalcollections.com हमने खुद बनाया और चलाया है, इसलिए असली बिज़नेस की दिक्कतें हम जानते हैं।"],
  ["Built for Indian small businesses", "भारतीय छोटे बिज़नेस के लिए", "Hindi and English, mobile-first, UPI/COD-friendly shops, WhatsApp-first enquiries.", "हिंदी और अंग्रेज़ी, मोबाइल-फर्स्ट, UPI/COD वाली दुकानें, WhatsApp पर पूछताछ।"],
  ["Clear, honest quotes", "साफ़ और ईमानदार कोटेशन", "We tell you what is realistic and what it costs before you commit.", "हम पहले ही बताते हैं कि क्या हो सकता है और कितना खर्च होगा।"],
  ["One team for build and growth", "बनाने से बढ़ाने तक एक टीम", "Website, SEO and tools from the same people.", "वेबसाइट, SEO और टूल्स एक ही टीम से।"],
];

export const IT_PROJECTS = [
  ["Mittal Collections online store", "मित्तल कलेक्शंस ऑनलाइन स्टोर", "A bilingual (Hindi/English) home-furnishing store with catalogue, cart, checkout, orders, rewards and SEO — our own live project.", "हिंदी/अंग्रेज़ी में होम फर्निशिंग स्टोर: कैटलॉग, कार्ट, चेकआउट, ऑर्डर, रिवॉर्ड्स और SEO — हमारा अपना लाइव प्रोजेक्ट।", "https://www.mittalcollections.com/"],
  ["Store admin & inventory dashboard", "स्टोर एडमिन और इन्वेंटरी डैशबोर्ड", "The back-office we use daily: products, stock, orders, returns, reports and email logs.", "रोज़ इस्तेमाल होने वाला बैक-ऑफिस: प्रोडक्ट, स्टॉक, ऑर्डर, रिटर्न, रिपोर्ट और ईमेल लॉग।", null],
];

export const IT_FAQS = [
  ["How much does a website cost?", "वेबसाइट की कीमत कितनी होती है?", "It depends on pages and features. Share your requirement and we will send a clear quote — there is no obligation.", "यह पेज और फीचर्स पर निर्भर है। अपनी ज़रूरत बताइए, हम साफ़ कोटेशन भेजेंगे — कोई बाध्यता नहीं।"],
  ["Do you work with businesses outside Ghaziabad?", "क्या आप गाज़ियाबाद के बाहर भी काम करते हैं?", "Yes. We work with businesses across India over call, WhatsApp and screen-share.", "हाँ, कॉल, WhatsApp और स्क्रीन-शेयर से पूरे भारत में।"],
  ["Can I manage the website myself?", "क्या मैं वेबसाइट खुद चला सकता हूँ?", "Yes. Where needed we build an admin panel so you can update products, prices and content yourself.", "हाँ, ज़रूरत हो तो हम एडमिन पैनल बनाते हैं ताकि आप खुद प्रोडक्ट, कीमत और कंटेंट बदल सकें।"],
  ["Will my website be in Hindi too?", "क्या वेबसाइट हिंदी में भी होगी?", "We can build bilingual Hindi/English sites, like our own store.", "हाँ, हम हिंदी/अंग्रेज़ी दोनों वाली वेबसाइट बना सकते हैं।"],
  ["Do you guarantee Google rankings?", "क्या आप Google रैंकिंग की गारंटी देते हैं?", "No one honestly can. We set up the technical foundations — indexing, speed, structure, Google Business — that give you the best chance.", "कोई ईमानदारी से नहीं दे सकता। हम इंडेक्सिंग, स्पीड, स्ट्रक्चर और Google Business जैसी नींव ठीक करते हैं।"],
  ["Do you offer support after launch?", "क्या लॉन्च के बाद सपोर्ट मिलता है?", "Post-launch support and any additional changes can be discussed and agreed upon separately for each project.", "वेबसाइट लॉन्च होने के बाद सहायता और अतिरिक्त बदलाव की शर्तें प्रत्येक प्रोजेक्ट के अनुसार अलग से तय की जाएँगी।"],
  ["How long will it take?", "इसमें कितना समय लगेगा?", "Timeline depends on the project scope and requirements. It will be discussed before work begins.", "समय प्रोजेक्ट के दायरे और ज़रूरतों पर निर्भर करता है। काम शुरू होने से पहले इस पर चर्चा की जाएगी।"],
  ["What do you need to start?", "काम शुरू करने के लिए आपको हमसे कौन-सी जानकारी चाहिए?", "Initial requirements and project details will be discussed before work begins.", "शुरुआती ज़रूरतों और प्रोजेक्ट की जानकारी पर काम शुरू होने से पहले चर्चा की जाएगी।"],
  ["How does payment work?", "भुगतान कैसे होता है?", "Payment terms and milestones will be agreed upon separately for each project.", "भुगतान की शर्तें और चरण हर प्रोजेक्ट के लिए अलग से तय किए जाएँगे।"],
];

export const IT_BUDGETS = ["Under ₹15,000", "₹15,000 – ₹50,000", "₹50,000 – ₹1,50,000", "Above ₹1,50,000", "Not sure yet"];


// Hero and section headings: [English, Hindi].
export const IT_HERO = {
  eyebrow: "Mittal Collections · IT Services",
  h1: ["Technology Solutions for Businesses", "बिज़नेस के लिए टेक्नोलॉजी सॉल्यूशंस"],
  sub: [
    "Websites, online stores, SEO and custom software for small businesses, retailers, startups and traders across India.",
    "छोटे बिज़नेस, रिटेलर, स्टार्टअप और ट्रेडर्स के लिए वेबसाइट, ऑनलाइन स्टोर, SEO और कस्टम सॉफ्टवेयर — पूरे भारत में।",
  ],
};
export const IT_HEADINGS = {
  services: ["Our Services", "हमारी सेवाएँ"],
  why: ["Why Choose Us", "हमें क्यों चुनें"],
  process: ["How We Work", "हम कैसे काम करते हैं"],
  work: ["Our Work", "हमारा काम"],
  faq: ["Frequently Asked Questions", "अक्सर पूछे जाने वाले सवाल"],
  quote: ["Get a Quote", "कोटेशन पाएँ"],
};

// Used by BOTH the React page and api/render.js (bot HTML), so the two can
// never drift apart. `siteUrl` is passed in to keep this file dependency-free.
export const buildItJsonLd = (isHindi, url, siteUrl) => {
  const i = isHindi ? 1 : 0;
  const lang = isHindi ? "hi" : "en";
  return [
    {
      "@context": "https://schema.org",
      "@type": "ProfessionalService",
      name: "Mittal Collections IT Services",
      url,
      description: IT_DESCRIPTION[lang],
      areaServed: { "@type": "Country", name: "India" },
      parentOrganization: { "@type": "Organization", name: "Mittal Collections", url: siteUrl },
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: "IT Services",
        itemListElement: IT_SERVICES.map((s) => ({
          "@type": "Offer",
          itemOffered: { "@type": "Service", name: s.title[i] },
        })),
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: IT_FAQS.map((f) => ({
        "@type": "Question",
        name: f[i],
        acceptedAnswer: { "@type": "Answer", text: f[i + 2] },
      })),
    },
  ];
};

// IT Services section (/it-services, /hi/it-services).
//
// The WhatsApp line is a SEPARATE line from the shop's and is shared with Accounting Services, so the
// number and the link builder live in businessContact.js (change the number there, once). The names
// below are kept so existing imports and tests keep working; the message text stays IT's own.
import { BUSINESS_WHATSAPP_NUMBER, buildBusinessWhatsAppUrl } from "./businessContact.js";
export const IT_WHATSAPP_NUMBER = BUSINESS_WHATSAPP_NUMBER; // +91 9711208074
// Shown under the WhatsApp button: an India-based line, without implying the services are India-only.
export const IT_WHATSAPP_NOTE = {
  en: "India-based contact: +91 9711208074",
  hi: "भारत-आधारित संपर्क: +91 9711208074",
};

export const IT_WHATSAPP_MESSAGE =
  "Hello Mittal Collections, I am interested in your IT Services. Please share more details about your services and pricing.";

export const buildItWhatsAppUrl = (message = IT_WHATSAPP_MESSAGE) => buildBusinessWhatsAppUrl(message);

// Enquiries reuse the existing POST /api/contact (name, email, mobile,
// subject, message). The IT-specific fields are folded into `message`, and
// the subject marks them so they are easy to tell apart in the admin inbox.
export const IT_ENQUIRY_SUBJECT = "IT Services Enquiry";

// Structured fields (name, business, email, phone, service, country, budget) are collapsed
// to one line and capped, so they can never add their own "Country:" / "Subject:" style
// lines to the message. The free-text details keep their line breaks but always come
// AFTER the structured header and a blank separator line.
const oneLine = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// International numbers: leading + (country code) required, then digits, spaces, ( ) and -, with 7-15 real digits.
export const isValidPhone = (v) => {
  const t = String(v ?? "").trim();
  if (!/^\+[0-9 ()-]{6,23}$/.test(t)) return false;
  const digits = t.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15;
};

// Country must be one of the list; "Other" additionally needs the typed country name.
export const isCountryValid = (country, otherCountry) => {
  if (!IT_COUNTRIES.includes(country)) return false;
  return country !== "Other" || String(otherCountry ?? "").trim().length > 0;
};

// IT Services has its own standalone privacy policy page (Admin > Pages, title "IT Services Privacy Policy").
// The page must exist before this path goes live, or the links to it will 404.
export const IT_PRIVACY_POLICY_PATH = "/policies/it-services-privacy-policy";
export const IT_PRIVACY_NOTE = {
  en: "We use the information you provide to respond to your enquiry and discuss the requested services. Please do not submit passwords, payment details or other sensitive personal information.",
  hi: "आपकी दी गई जानकारी का उपयोग आपकी पूछताछ का जवाब देने और संबंधित सेवाओं पर चर्चा के लिए किया जाएगा। कृपया पासवर्ड, भुगतान की जानकारी या अन्य संवेदनशील निजी जानकारी न भेजें।",
};
export const IT_PRIVACY_LINK_LABEL = { en: "Privacy Policy", hi: "प्राइवेसी पॉलिसी" };

// A random id for ONE enquiry attempt. It is sent with the enquiry so the server can
// recognise a retry or double-click and not save or email it twice. null when the
// browser cannot make one (the enquiry then simply goes without it).
export const newRequestId = () => {
  try {
    return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null;
  } catch {
    return null;
  }
};

export const buildEnquiryPayload = ({ name, businessName, mobile, country, otherCountry, email, service, budget, details }, requestId = null) => ({
  ...(requestId ? { requestId } : {}),
  name: oneLine(name, 100),
  email: oneLine(email, 254),
  mobile: oneLine(mobile, 24),
  subject: IT_ENQUIRY_SUBJECT,
  message: [
    `Country: ${country === "Other" && oneLine(otherCountry, 60) ? `Other - ${oneLine(otherCountry, 60)}` : oneLine(country, 60) || "-"}`,
    `Business: ${oneLine(businessName, 100) || "-"}`,
    `Service: ${oneLine(service, 80) || "-"}`,
    `Budget: ${oneLine(budget, 60) || "Not specified"}`,
    "",
    String(details ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 2000),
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
  en: "Mittal Collections IT Services: business websites, e-commerce stores, SEO & Google Business setup and custom software for small businesses, retailers and startups worldwide.",
  hi: "मित्तल कलेक्शंस IT सर्विसेज़: छोटे बिज़नेस, रिटेलर और स्टार्टअप के लिए बिज़नेस वेबसाइट, ई-कॉमर्स स्टोर, SEO और Google Business सेटअप और कस्टम सॉफ्टवेयर — दुनिया भर में।",
};

export const IT_STEPS = [
  ["Understand Requirements", "ज़रूरतें समझना", "We listen to your business, customers and goals.", "हम आपका बिज़नेस, ग्राहक और लक्ष्य समझते हैं।"],
  ["Plan the Solution", "समाधान की योजना", "You get a clear scope, timeline and quote before work starts.", "काम शुरू होने से पहले आपको साफ़ स्कोप, टाइमलाइन और कोटेशन मिलता है।"],
  ["Design & Develop", "डिज़ाइन और डेवलपमेंट", "We build it and show you progress along the way.", "हम इसे बनाते हैं और बीच-बीच में आपको प्रगति दिखाते हैं।"],
  ["Test & Review", "टेस्ट और रिव्यू", "We test the work and review it with you before it goes live.", "लाइव होने से पहले हम काम को टेस्ट करते हैं और आपके साथ रिव्यू करते हैं।"],
  ["Deploy & Support", "डिप्लॉय और सपोर्ट", "We launch it, and help after launch as agreed for the project.", "हम इसे लाइव करते हैं, और लॉन्च के बाद प्रोजेक्ट के अनुसार तय सहायता देते हैं।"],
];


export const IT_WHY = [
  ["We run our own live online store", "हम खुद एक लाइव ऑनलाइन स्टोर चलाते हैं", "mittalcollections.com is built and maintained by us, so we know real business problems first-hand.", "mittalcollections.com हमने खुद बनाया और चलाया है, इसलिए असली बिज़नेस की दिक्कतें हम जानते हैं।"],
  ["Built for small and growing businesses", "छोटे और बढ़ते बिज़नेस के लिए", "Practical, mobile-first websites and tools sized to your business, in English and Hindi.", "आपके बिज़नेस के हिसाब से व्यावहारिक, मोबाइल-फर्स्ट वेबसाइट और टूल्स, अंग्रेज़ी और हिंदी में।"],
  ["Clear, honest quotes", "साफ़ और ईमानदार कोटेशन", "We tell you what is realistic and what it costs before you commit.", "हम पहले ही बताते हैं कि क्या हो सकता है और कितना खर्च होगा।"],
  ["One team for build and growth", "बनाने से बढ़ाने तक एक टीम", "Website, SEO and tools from the same people.", "वेबसाइट, SEO और टूल्स एक ही टीम से।"],
  ["Clear structure, tested work", "साफ़ ढाँचा, टेस्ट किया हुआ काम", "We use a clear development structure and test our work to make future updates and changes easier.", "हम स्पष्ट डेवलपमेंट स्ट्रक्चर अपनाते हैं और काम को टेस्ट करते हैं, ताकि भविष्य में अपडेट और बदलाव करना आसान हो।"],
];

export const IT_PROJECTS = [
  ["Mittal Collections online store", "मित्तल कलेक्शंस ऑनलाइन स्टोर", "A bilingual (Hindi/English) home-furnishing store with catalogue, cart, checkout, orders, rewards and SEO — our own live project.", "हिंदी/अंग्रेज़ी में होम फर्निशिंग स्टोर: कैटलॉग, कार्ट, चेकआउट, ऑर्डर, रिवॉर्ड्स और SEO — हमारा अपना लाइव प्रोजेक्ट।", "https://www.mittalcollections.com/"],
  ["Store admin & inventory dashboard", "स्टोर एडमिन और इन्वेंटरी डैशबोर्ड", "The back-office we use daily: products, stock, orders, returns, reports and email logs.", "रोज़ इस्तेमाल होने वाला बैक-ऑफिस: प्रोडक्ट, स्टॉक, ऑर्डर, रिटर्न, रिपोर्ट और ईमेल लॉग।", null],
];

export const IT_FAQS = [
  ["How much does a website cost?", "वेबसाइट की कीमत कितनी होती है?", "It depends on pages and features. Share your requirement and we will send a clear quote — there is no obligation.", "यह पेज और फीचर्स पर निर्भर है। अपनी ज़रूरत बताइए, हम साफ़ कोटेशन भेजेंगे — कोई बाध्यता नहीं।"],
  ["Can you work with my business from another country?", "क्या आप दूसरे देश के बिज़नेस के साथ काम कर सकते हैं?", "Yes. Projects are handled remotely by email, WhatsApp, calls and screen-share. Tell us your country and requirement and we will reply with a custom quote.", "हाँ, प्रोजेक्ट ईमेल, WhatsApp, कॉल और स्क्रीन-शेयर से दूर से संभाले जाते हैं। अपना देश और ज़रूरत बताइए, हम कस्टम कोटेशन भेजेंगे।"],
  ["Can I manage the website myself?", "क्या मैं वेबसाइट खुद चला सकता हूँ?", "Yes. Where needed we build an admin panel so you can update products, prices and content yourself.", "हाँ, ज़रूरत हो तो हम एडमिन पैनल बनाते हैं ताकि आप खुद प्रोडक्ट, कीमत और कंटेंट बदल सकें।"],
  ["Can my website be in Hindi as well as English?", "क्या वेबसाइट अंग्रेज़ी के साथ हिंदी में भी हो सकती है?", "Yes, we can build bilingual Hindi/English sites, like our own store.", "हाँ, हम हिंदी/अंग्रेज़ी दोनों वाली वेबसाइट बना सकते हैं, जैसे हमारा अपना स्टोर।"],
  ["Do you guarantee Google rankings?", "क्या आप Google रैंकिंग की गारंटी देते हैं?", "No one honestly can. We set up the technical foundations — indexing, speed, structure, Google Business — that give you the best chance.", "कोई ईमानदारी से नहीं दे सकता। हम इंडेक्सिंग, स्पीड, स्ट्रक्चर और Google Business जैसी नींव ठीक करते हैं।"],
  ["Which technologies do you work with?", "आप किन टेक्नोलॉजी पर काम करते हैं?", "We work with C#, .NET and ASP.NET Core, SQL Server, PostgreSQL, MongoDB, React, JavaScript and Node.js. We choose what suits your project.", "हम C#, .NET और ASP.NET Core, SQL Server, PostgreSQL, MongoDB, React, JavaScript और Node.js पर काम करते हैं। आपके प्रोजेक्ट के लिए जो सही हो, हम वही चुनते हैं।"],
  ["Do you offer support after launch?", "क्या लॉन्च के बाद सपोर्ट मिलता है?", "Post-launch support and any additional changes can be discussed and agreed upon separately for each project.", "वेबसाइट लॉन्च होने के बाद सहायता और अतिरिक्त बदलाव की शर्तें प्रत्येक प्रोजेक्ट के अनुसार अलग से तय की जाएँगी।"],
  ["How long will it take?", "इसमें कितना समय लगेगा?", "Timeline depends on the project scope and requirements. It will be discussed before work begins.", "समय प्रोजेक्ट के दायरे और ज़रूरतों पर निर्भर करता है। काम शुरू होने से पहले इस पर चर्चा की जाएगी।"],
  ["What do you need to start?", "काम शुरू करने के लिए आपको हमसे कौन-सी जानकारी चाहिए?", "Initial requirements and project details will be discussed before work begins.", "शुरुआती ज़रूरतों और प्रोजेक्ट की जानकारी पर काम शुरू होने से पहले चर्चा की जाएगी।"],
  ["How does payment work?", "भुगतान कैसे होता है?", "Payment terms and milestones will be agreed upon separately for each project.", "भुगतान की शर्तें और चरण हर प्रोजेक्ट के लिए अलग से तय किए जाएँगे।"],
];

export const IT_COUNTRIES = [
  "Afghanistan",
  "Albania",
  "Algeria",
  "Andorra",
  "Angola",
  "Antigua and Barbuda",
  "Argentina",
  "Armenia",
  "Australia",
  "Austria",
  "Azerbaijan",
  "Bahamas",
  "Bahrain",
  "Bangladesh",
  "Barbados",
  "Belarus",
  "Belgium",
  "Belize",
  "Benin",
  "Bhutan",
  "Bolivia",
  "Bosnia and Herzegovina",
  "Botswana",
  "Brazil",
  "Brunei",
  "Bulgaria",
  "Burkina Faso",
  "Burundi",
  "Cambodia",
  "Cameroon",
  "Canada",
  "Cape Verde",
  "Central African Republic",
  "Chad",
  "Chile",
  "China",
  "Colombia",
  "Comoros",
  "Congo",
  "Costa Rica",
  "Croatia",
  "Cuba",
  "Cyprus",
  "Czech Republic",
  "Denmark",
  "Djibouti",
  "Dominica",
  "Dominican Republic",
  "DR Congo",
  "Ecuador",
  "Egypt",
  "El Salvador",
  "Equatorial Guinea",
  "Eritrea",
  "Estonia",
  "Eswatini",
  "Ethiopia",
  "Fiji",
  "Finland",
  "France",
  "Gabon",
  "Gambia",
  "Georgia",
  "Germany",
  "Ghana",
  "Greece",
  "Grenada",
  "Guatemala",
  "Guinea",
  "Guinea-Bissau",
  "Guyana",
  "Haiti",
  "Honduras",
  "Hong Kong",
  "Hungary",
  "Iceland",
  "India",
  "Indonesia",
  "Iran",
  "Iraq",
  "Ireland",
  "Israel",
  "Italy",
  "Ivory Coast",
  "Jamaica",
  "Japan",
  "Jordan",
  "Kazakhstan",
  "Kenya",
  "Kiribati",
  "Kuwait",
  "Kyrgyzstan",
  "Laos",
  "Latvia",
  "Lebanon",
  "Lesotho",
  "Liberia",
  "Libya",
  "Liechtenstein",
  "Lithuania",
  "Luxembourg",
  "Madagascar",
  "Malawi",
  "Malaysia",
  "Maldives",
  "Mali",
  "Malta",
  "Marshall Islands",
  "Mauritania",
  "Mauritius",
  "Mexico",
  "Micronesia",
  "Moldova",
  "Monaco",
  "Mongolia",
  "Montenegro",
  "Morocco",
  "Mozambique",
  "Myanmar",
  "Namibia",
  "Nauru",
  "Nepal",
  "Netherlands",
  "New Zealand",
  "Nicaragua",
  "Niger",
  "Nigeria",
  "North Korea",
  "North Macedonia",
  "Norway",
  "Oman",
  "Pakistan",
  "Palau",
  "Palestine",
  "Panama",
  "Papua New Guinea",
  "Paraguay",
  "Peru",
  "Philippines",
  "Poland",
  "Portugal",
  "Qatar",
  "Romania",
  "Russia",
  "Rwanda",
  "Saint Kitts and Nevis",
  "Saint Lucia",
  "Saint Vincent and the Grenadines",
  "Samoa",
  "San Marino",
  "Sao Tome and Principe",
  "Saudi Arabia",
  "Senegal",
  "Serbia",
  "Seychelles",
  "Sierra Leone",
  "Singapore",
  "Slovakia",
  "Slovenia",
  "Solomon Islands",
  "Somalia",
  "South Africa",
  "South Korea",
  "South Sudan",
  "Spain",
  "Sri Lanka",
  "Sudan",
  "Suriname",
  "Sweden",
  "Switzerland",
  "Syria",
  "Taiwan",
  "Tajikistan",
  "Tanzania",
  "Thailand",
  "Timor-Leste",
  "Togo",
  "Tonga",
  "Trinidad and Tobago",
  "Tunisia",
  "Turkey",
  "Turkmenistan",
  "Tuvalu",
  "Uganda",
  "Ukraine",
  "United Arab Emirates",
  "United Kingdom",
  "United States",
  "Uruguay",
  "Uzbekistan",
  "Vanuatu",
  "Vatican City",
  "Venezuela",
  "Vietnam",
  "Yemen",
  "Zambia",
  "Zimbabwe",
  "Other",
];


// Hero and section headings: [English, Hindi].
export const IT_HERO = {
  eyebrow: "Mittal Collections · IT Services",
  h1: ["Technology That Moves Your Business Forward", "टेक्नोलॉजी जो आपके बिज़नेस को आगे बढ़ाए"],
  sub: [
    "Practical technology solutions to help businesses worldwide build, improve and maintain their digital systems.",
    "दुनिया भर के व्यवसायों को अपने डिजिटल सिस्टम बनाने, बेहतर करने और बनाए रखने में मदद करने वाले व्यावहारिक टेक्नोलॉजी सॉल्यूशंस।",
  ],
};
export const IT_HEADINGS = {
  services: ["Our Services", "हमारी सेवाएँ"],
  why: ["Why Choose Us", "हमें क्यों चुनें"],
  process: ["Our Development Approach", "हमारी डेवलपमेंट प्रक्रिया"],
  work: ["Our Work", "हमारा काम"],
  faq: ["Frequently Asked Questions", "अक्सर पूछे जाने वाले सवाल"],
  quote: ["Get a Quote", "कोटेशन पाएँ"],
  about: ["Who We Are", "हम कौन हैं"],
  tech: ["Technology Expertise", "हमारी तकनीकी विशेषज्ञता"],
  others: ["Explore Mittal Collections", "Mittal Collections को जानें"],
  cta: ["Have a Project in Mind?", "क्या आपके मन में कोई प्रोजेक्ट है?"],
  more: ["More ways we help", "हम और कैसे मदद करते हैं"],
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
      areaServed: "Worldwide",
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

// ---- Page sections added in the redesign (all [English, Hindi]) ----

// "Who We Are": only statements already made elsewhere on this page (own live store,
// Hindi + English sites, remote work). No numbers, clients or awards.
export const IT_ABOUT = {
  lead: ["Practical technology for real business needs.", "वास्तविक बिज़नेस ज़रूरतों के लिए व्यावहारिक टेक्नोलॉजी।"],
  body: [
    "We focus on practical technology solutions for business needs, including websites, online stores and business software.",
    "हम बिज़नेस की ज़रूरतों के लिए व्यावहारिक टेक्नोलॉजी सॉल्यूशंस पर ध्यान देते हैं, जिनमें वेबसाइट, ऑनलाइन स्टोर और बिज़नेस सॉफ्टवेयर शामिल हैं।",
  ],
};

// Small proof points under the hero; each one is stated elsewhere on the page.
export const IT_TRUST = [
  ["Hindi and English websites", "हिंदी और अंग्रेज़ी वेबसाइट"],
  ["Remote work, worldwide", "रिमोट काम, दुनिया भर में"],
  ["Our own live online store", "हमारा अपना लाइव ऑनलाइन स्टोर"],
];

// Technologies the owner confirmed. Names stay in English. No certifications, partnerships or
// client claims. `icon` is a key the page maps to an icon.
export const IT_TECH = [
  { key: "microsoft", icon: "layers", title: ["Microsoft stack", "माइक्रोसॉफ्ट स्टैक"], items: ["C#", ".NET / ASP.NET Core", "ASP.NET Web API"] },
  { key: "database", icon: "database", title: ["Databases", "डेटाबेस"], items: ["SQL Server", "PostgreSQL", "MongoDB"] },
  { key: "frontend", icon: "desktop", title: ["Frontend", "फ्रंटएंड"], items: ["React", "JavaScript"] },
  { key: "backend", icon: "server", title: ["Backend", "बैकएंड"], items: ["Node.js / Express"] },
  { key: "tools", icon: "tools", title: ["Tools", "टूल्स"], items: ["Git / GitHub", "REST APIs"] },
];
export const IT_TECH_INTRO = [
  "The tools we use to build and run your project.",
  "वे टूल्स जिनसे हम आपका प्रोजेक्ट बनाते और चलाते हैं।",
];

// The other sections of this website. Paths must be real routes (checked by a test).
// The CS Geetika Mittal site is an individual professional PROFILE only (owner decision, ICSI
// caution in src/cs-geetika/content.js): do not describe it as a service and keep the wording of
// its own site. It has no Hindi version, so both languages link to the same page.
export const IT_OTHER_INTRO = [
  "Explore our different business offerings across home furnishing, technology and professional services.",
  "होम फर्निशिंग, टेक्नोलॉजी और पेशेवर सेवाओं में हमारी अलग-अलग सेवाओं को जानें।",
];
// The four offerings. `current` marks this page itself ("You are here"); its CTA scrolls to the form.
// `url` = full external address (the shop, so the link survives a future domain split);
// otherwise `path` = [English route, Hindi route] inside this app. Both are checked by a test.
// The shop is a home-furnishing shop, not an IT or professional service.
export const IT_OTHER_SERVICES = [
  {
    key: "shop",
    icon: "shop",
    title: ["Mittal Collections", "Mittal Collections"],
    desc: [
      "Home furnishing and online shopping: bedsheets, comforters, curtains, towels, table runners, mattress covers and other home furnishing products. Online delivery is currently available to eligible PIN codes in Uttar Pradesh.",
      "होम फर्निशिंग और ऑनलाइन शॉपिंग: बेडशीट, कंफर्टर, पर्दे, तौलिए, टेबल रनर, मैट्रेस कवर और अन्य होम फर्निशिंग प्रोडक्ट। फिलहाल ऑनलाइन डिलीवरी उत्तर प्रदेश के पात्र PIN कोड पर उपलब्ध है।",
    ],
    cta: ["Explore Home Collection", "होम कलेक्शन देखें"],
    url: "https://www.mittalcollections.com/",
    path: ["/", "/"],
  },
  {
    key: "it",
    icon: "laptop",
    current: true,
    badge: ["You are here", "आप यहाँ हैं"],
    title: ["IT Services", "IT Services"],
    desc: [
      "Website development, software and application solutions.",
      "वेबसाइट डेवलपमेंट, सॉफ्टवेयर और एप्लिकेशन सॉल्यूशंस।",
    ],
    cta: ["Discuss Your Project", "अपने प्रोजेक्ट पर चर्चा करें"],
    href: "#enquiry",
    path: ["/it-services", "/hi/it-services"],
  },
  {
    key: "accounting",
    icon: "calculator",
    title: ["Accounting & Bookkeeping Services", "अकाउंटिंग और बुककीपिंग सर्विसेज़"],
    desc: [
      "Accounting and bookkeeping, Tally Prime data entry, MIS reporting and accounting support for small businesses.",
      "छोटे बिज़नेस के लिए अकाउंटिंग और बुककीपिंग, Tally Prime डेटा एंट्री, MIS रिपोर्टिंग और अकाउंटिंग सहायता।",
    ],
    cta: ["Explore Accounting Services", "अकाउंटिंग सर्विसेज़ देखें"],
    path: ["/accounting-services", "/hi/accounting-services"],
  },
  {
    key: "cs",
    icon: "profile",
    title: ["CS Geetika Mittal", "CS गीतिका मित्तल"],
    desc: [
      "An individual professional profile focused on company law and corporate compliance.",
      "कंपनी कानून और कॉर्पोरेट अनुपालन पर केंद्रित एक व्यक्तिगत पेशेवर प्रोफ़ाइल।",
    ],
    cta: ["Visit Website", "वेबसाइट देखें"],
    path: ["/cs-geetika-mittal", "/cs-geetika-mittal"],
  },
];

// Compact capability cards shown under the four detailed service cards.
export const IT_MORE_SERVICES = [
  { key: "webapp", icon: "webapp", title: ["Web Application Development", "वेब एप्लिकेशन डेवलपमेंट"], desc: ["Browser-based business applications built with React, Node.js and .NET.", "React, Node.js और .NET से बने ब्राउज़र-आधारित बिज़नेस एप्लिकेशन।"] },
  { key: "api", icon: "api", title: ["API Development & Integration", "API डेवलपमेंट और इंटीग्रेशन"], desc: ["REST APIs and integrations that connect your website, software and other systems.", "REST API और इंटीग्रेशन जो आपकी वेबसाइट, सॉफ्टवेयर और अन्य सिस्टम को जोड़ते हैं।"] },
  { key: "database", icon: "database", title: ["Database Solutions", "डेटाबेस समाधान"], desc: ["Database design and setup on SQL Server, PostgreSQL or MongoDB.", "SQL Server, PostgreSQL या MongoDB पर डेटाबेस डिज़ाइन और सेटअप।"] },
  { key: "support", icon: "support", title: ["Application Support & Maintenance", "एप्लिकेशन सपोर्ट और मेंटेनेंस"], desc: ["Fixes, updates and improvements after launch, agreed separately for each project.", "लॉन्च के बाद सुधार, अपडेट और रखरखाव, हर प्रोजेक्ट के लिए अलग से तय।"] },
];

export const IT_CTA = {
  text: [
    "Let's discuss your requirements and explore the right technology solution.",
    "आइए आपकी ज़रूरतों पर चर्चा करें और सही टेक्नोलॉजी सॉल्यूशन खोजें।",
  ],
};

// Accounting & Bookkeeping Services section (/accounting-services,
// /hi/accounting-services).
//
// Single source for the React page (pages/AccountingServices.jsx) AND the bot
// HTML in api/render.js, so the two can never drift apart. Dependency-free
// apart from the shared business WhatsApp line in businessContact.js (it does not import itServices.js).
//
// Wording rules (owner + reviewer decision, 2026-12-18):
//  - We are NOT a CA firm. Never claim CA services, certification, statutory
//    audit, tax-return filing/representation, or a CA partnership.
//  - No published prices: pricing is "Custom Quote".
//  - No testimonials, client counts or other unverifiable stats.
//  - The public form must not collect financial documents.
import { buildBusinessWhatsAppUrl } from "./businessContact.js";

// Same business WhatsApp line as IT Services (defined once, in businessContact.js).
export const AC_WHATSAPP_MESSAGE =
  "Hello Mittal Collections, I am interested in your Accounting & Bookkeeping Services. Please share more details.";
export const buildAcWhatsAppUrl = () => buildBusinessWhatsAppUrl(AC_WHATSAPP_MESSAGE);

// Enquiries reuse the existing POST /api/contact; the subject marks them in
// the admin inbox. No document upload, no bank or tax identifiers.
export const AC_ENQUIRY_SUBJECT = "Accounting Services Enquiry";

// A random id for ONE enquiry attempt, so the server can recognise a retry and not
// save or email it twice. null when the browser cannot make one.
export const newAcRequestId = () => {
  try {
    return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null;
  } catch {
    return null;
  }
};

export const buildAcEnquiryPayload = ({ name, businessName, mobile, email, businessType, service, details }, requestId = null) => ({
  ...(requestId ? { requestId } : {}),
  name: String(name || "").trim(),
  email: String(email || "").trim(),
  mobile: String(mobile || "").trim(),
  subject: AC_ENQUIRY_SUBJECT,
  message: [
    `Business: ${String(businessName || "").trim() || "-"}`,
    `Business type: ${businessType || "-"}`,
    `Service needed: ${service || "-"}`,
    "",
    String(details || "").trim(),
  ].join("\n"),
});

export const AC_TITLE = {
  en: "Accounting & Bookkeeping Services for Small Businesses",
  hi: "छोटे बिज़नेस के लिए अकाउंटिंग और बुककीपिंग सर्विसेज़",
};
export const AC_DESCRIPTION = {
  en: "Bookkeeping, Tally Prime data entry, bank and party reconciliation, monthly MIS reports and GST billing support for traders, retailers and small businesses in Ghaziabad, Delhi NCR and across India.",
  hi: "ट्रेडर, रिटेलर और छोटे बिज़नेस के लिए बुककीपिंग, Tally Prime डेटा एंट्री, बैंक और पार्टी रिकंसिलिएशन, मंथली MIS रिपोर्ट और GST बिलिंग सपोर्ट — गाज़ियाबाद, दिल्ली NCR और पूरे भारत में।",
};

export const AC_HERO = {
  eyebrow: "Mittal Collections · Accounting Services",
  h1: ["Accounting & Bookkeeping for Small Businesses", "छोटे बिज़नेस के लिए अकाउंटिंग और बुककीपिंग"],
  sub: [
    "We keep your books in order in Tally Prime and give you a clear monthly picture of sales, purchases, stock and outstanding, so you can focus on running your business.",
    "हम आपकी बुक्स Tally Prime में सही रखते हैं और हर महीने बिक्री, खरीद, स्टॉक और बकाया की साफ़ तस्वीर देते हैं, ताकि आप अपना बिज़नेस चलाने पर ध्यान दें।",
  ],
  // Keeps the two businesses apart for a first-time visitor.
  note: [
    "A separate service from our home-furnishing store.",
    "यह हमारे होम फर्निशिंग स्टोर से अलग सेवा है।",
  ],
};

export const AC_HEADINGS = {
  services: ["Our Accounting Services", "हमारी अकाउंटिंग सेवाएँ"],
  who: ["Who We Help", "हम किनकी मदद करते हैं"],
  why: ["Why Choose Our Services", "हमारी सेवाएँ क्यों चुनें"],
  process: ["How It Works", "यह कैसे काम करता है"],
  pricing: ["Pricing", "कीमत"],
  boundary: ["What We Do, and What Needs a CA", "हम क्या करते हैं और क्या CA से करवाना होता है"],
  faq: ["Frequently Asked Questions", "अक्सर पूछे जाने वाले सवाल"],
  enquiry: ["Send Your Enquiry", "अपनी पूछताछ भेजें"],
};

// `title`/`points` entries are [English, Hindi].
export const AC_SERVICES = [
  {
    key: "bookkeeping",
    title: ["Bookkeeping & Accounting", "बुककीपिंग और अकाउंटिंग"],
    points: [
      ["Accounting data entry: sales, purchases, receipts and payments", "अकाउंटिंग डेटा एंट्री: बिक्री, खरीद, रसीद और भुगतान"],
      ["Day-to-day books kept up to date", "रोज़ की बुक्स अप-टू-डेट रखना"],
      ["Debtors and creditors reconciliation", "डेबटर्स और क्रेडिटर्स रिकंसिलिएशन"],
      ["Stock accounting support", "स्टॉक अकाउंटिंग सपोर्ट"],
    ],
  },
  {
    key: "tally",
    title: ["Tally Prime Services", "Tally Prime सेवाएँ"],
    points: [
      ["Tally Prime data entry and maintenance", "Tally Prime डेटा एंट्री और मेंटेनेंस"],
      ["Tally Prime setup and migration help", "Tally Prime सेटअप और माइग्रेशन में मदद"],
      ["Tally data cleanup and correction", "Tally डेटा की सफ़ाई और सुधार"],
    ],
  },
  {
    key: "reports",
    title: ["Reports & Reconciliation", "रिपोर्ट और रिकंसिलिएशन"],
    points: [
      ["Monthly accounting and MIS reports", "मंथली अकाउंटिंग और MIS रिपोर्ट"],
      ["Bank reconciliation", "बैंक रिकंसिलिएशन"],
      ["Profit & Loss and Balance Sheet preparation support", "प्रॉफ़िट & लॉस और बैलेंस शीट तैयार करने में सहयोग"],
    ],
  },
  {
    key: "gst",
    title: ["GST Billing & Data Support", "GST बिलिंग और डेटा सपोर्ट"],
    points: [
      ["GST invoice and billing setup", "GST इनवॉइस और बिलिंग सेटअप"],
      ["GST data preparation and reconciliation support", "GST डेटा तैयार करने और रिकंसिलिएशन में सहयोग"],
      ["Coordination with your CA or tax professional", "आपके CA या टैक्स प्रोफेशनल के साथ तालमेल"],
    ],
  },
];

export const AC_WHO = [
  ["Small traders", "छोटे ट्रेडर"],
  ["Retail shop owners", "रिटेल दुकानदार"],
  ["Wholesalers", "होलसेलर"],
  ["Distributors", "डिस्ट्रीब्यूटर"],
  ["Small businesses and start-ups", "छोटे बिज़नेस और स्टार्ट-अप"],
];

// [title en, title hi, text en, text hi]
export const AC_WHY = [
  ["Backed by practical experience", "व्यावहारिक अनुभव के साथ", "Accounting and bookkeeping support backed by practical experience with Tally and business accounts.", "Tally और बिज़नेस अकाउंट्स के व्यावहारिक अनुभव के साथ अकाउंटिंग और बुककीपिंग सपोर्ट।"],
  ["Reports in simple language", "आसान भाषा में रिपोर्ट", "You get a clear monthly summary you can actually read: what you sold, bought, owe and are owed.", "हर महीने ऐसा साफ़ सार जो आप सच में समझ सकें: क्या बेचा, क्या खरीदा, कितना देना है और कितना मिलना है।"],
  ["Across India and Delhi NCR", "पूरे भारत और दिल्ली-NCR में", "In-person meetings are available across Delhi NCR by prior appointment, subject to availability. Remote services are also available across India.", "दिल्ली-NCR में पूर्व नियुक्ति और उपलब्धता के आधार पर व्यक्तिगत बैठक की सुविधा उपलब्ध है। पूरे भारत में रिमोट सेवाएँ भी उपलब्ध हैं।"],
  ["Clear scope, honest limits", "साफ़ दायरा, ईमानदार सीमाएँ", "We tell you upfront what we do and what must be done by a CA, so there are no surprises.", "हम पहले ही बताते हैं कि हम क्या करते हैं और क्या CA से करवाना ज़रूरी है, ताकि बाद में कोई उलझन न हो।"],
];

// [title en, title hi, text en, text hi]
export const AC_STEPS = [
  ["Enquiry", "पूछताछ", "Tell us about your business and what is not working in your books today.", "अपने बिज़नेस के बारे में बताइए और यह भी कि आपकी बुक्स में अभी क्या दिक्कत है।"],
  ["Scope and quote", "दायरा और कोटेशन", "We agree what work is needed and send a clear quote before starting.", "कौन-सा काम चाहिए, यह तय करते हैं और शुरू करने से पहले साफ़ कोटेशन भेजते हैं।"],
  ["Setup", "सेटअप", "Tally Prime setup or cleanup. Document-sharing arrangements will be agreed with each client before any financial documents are exchanged.", "Tally Prime का सेटअप या सफ़ाई। फ़ाइनेंशियल दस्तावेज़ साझा करने से पहले हर क्लाइंट के साथ साझा करने का तरीका तय किया जाएगा।"],
  ["Monthly work", "मंथली काम", "You share your records, we enter, reconcile and keep the books current.", "आप अपने रिकॉर्ड भेजते हैं, हम एंट्री और रिकंसिलिएशन करके बुक्स अप-टू-डेट रखते हैं।"],
  ["Report and review", "रिपोर्ट और समीक्षा", "A monthly report and a short call to walk you through it.", "हर महीने की रिपोर्ट और उसे समझाने के लिए एक छोटी कॉल।"],
];

export const AC_PRICING = {
  label: ["Custom Quote", "कस्टम कोटेशन"],
  text: [
    "Every business is different, so we price by the amount of work: how many entries and bank accounts, whether GST billing is involved, and how often you need reports. Tell us about your business and we will send a clear quote before any work starts. There is no obligation.",
    "हर बिज़नेस अलग होता है, इसलिए हम काम की मात्रा के हिसाब से कीमत तय करते हैं: कितनी एंट्री और बैंक अकाउंट, GST बिलिंग है या नहीं, और रिपोर्ट कितनी बार चाहिए। अपने बिज़नेस के बारे में बताइए, काम शुरू होने से पहले हम साफ़ कोटेशन भेजेंगे। कोई बाध्यता नहीं।",
  ],
};

export const AC_BOUNDARY = {
  does: {
    title: ["We do", "हम करते हैं"],
    items: [
      ["Bookkeeping, Tally Prime entry and maintenance", "बुककीपिंग, Tally Prime एंट्री और मेंटेनेंस"],
      ["Reconciliations and monthly MIS reports", "रिकंसिलिएशन और मंथली MIS रिपोर्ट"],
      ["GST invoice setup and GST data preparation support", "GST इनवॉइस सेटअप और GST डेटा तैयार करने में सहयोग"],
    ],
  },
  needs: {
    title: ["Needs a qualified CA or tax professional", "इसके लिए योग्य CA या टैक्स प्रोफेशनल चाहिए"],
    items: [
      ["Statutory or tax audit and certification", "स्टैच्युटरी या टैक्स ऑडिट और सर्टिफिकेशन"],
      ["Filing returns or representing you before tax authorities", "रिटर्न फ़ाइल करना या टैक्स विभाग में आपका प्रतिनिधित्व"],
      ["Tax advice and planning", "टैक्स सलाह और प्लानिंग"],
    ],
  },
  note: [
    "Mittal Collections Accounting Services is not a CA firm and does not offer these services. If you need them, we can coordinate with your own CA or tax professional.",
    "Mittal Collections Accounting Services CA फ़र्म नहीं है और ये सेवाएँ नहीं देती। ज़रूरत हो तो हम आपके अपने CA या टैक्स प्रोफेशनल के साथ तालमेल कर सकते हैं।",
  ],
};

export const AC_FAQS = [
  ["Are you a Chartered Accountant (CA)?", "क्या आप चार्टर्ड अकाउंटेंट (CA) हैं?", "No. We provide bookkeeping and accounting support. Audit, certification, return filing and tax advice must be done by a qualified CA or tax professional, and we can coordinate with yours.", "नहीं। हम बुककीपिंग और अकाउंटिंग सपोर्ट देते हैं। ऑडिट, सर्टिफिकेशन, रिटर्न फ़ाइलिंग और टैक्स सलाह योग्य CA या टैक्स प्रोफेशनल को करनी होती है, और हम आपके CA के साथ तालमेल कर सकते हैं।"],
  ["Do you file GST returns or income tax returns?", "क्या आप GST या इनकम टैक्स रिटर्न फ़ाइल करते हैं?", "No. We prepare and reconcile the data from your books so your CA or GST practitioner can file on time and with less effort.", "नहीं। हम आपकी बुक्स से डेटा तैयार और रिकंसाइल करते हैं, ताकि आपका CA या GST प्रैक्टिशनर समय पर और आसानी से फ़ाइल कर सके।"],
  ["Which accounting software do you work on?", "आप कौन-सा अकाउंटिंग सॉफ्टवेयर इस्तेमाल करते हैं?", "Tally Prime. If you are on an older Tally version or have messy data, we can help you migrate and clean it up.", "Tally Prime। अगर आप पुराना Tally इस्तेमाल करते हैं या डेटा बिखरा हुआ है, तो हम माइग्रेशन और सफ़ाई में मदद कर सकते हैं।"],
  ["Do you work only in Ghaziabad?", "क्या आप सिर्फ़ गाज़ियाबाद में काम करते हैं?", "No. In-person meetings are available across Delhi NCR by prior appointment, subject to availability. Remote services are also available across India.", "नहीं। दिल्ली-NCR में पूर्व नियुक्ति और उपलब्धता के आधार पर व्यक्तिगत बैठक की सुविधा उपलब्ध है। पूरे भारत में रिमोट सेवाएँ भी उपलब्ध हैं।"],
  ["Is my business data kept private?", "क्या मेरे बिज़नेस का डेटा गोपनीय रहता है?", "We handle client financial information confidentially and use it only for agreed service purposes. Information is shared with an authorised professional only with the client's consent or where legally required. Document-sharing arrangements will be agreed with each client before any financial documents are exchanged. Please do not send bills or bank statements through the enquiry form.", "हम क्लाइंट की वित्तीय जानकारी गोपनीय रखते हैं और उसे सिर्फ़ तय की गई सेवा के लिए इस्तेमाल करते हैं। जानकारी किसी अधिकृत प्रोफेशनल के साथ तभी साझा की जाती है जब क्लाइंट की सहमति हो या कानूनन ज़रूरी हो। फ़ाइनेंशियल दस्तावेज़ साझा करने से पहले हर क्लाइंट के साथ साझा करने का तरीका तय किया जाएगा। कृपया पूछताछ फ़ॉर्म में बिल या बैंक स्टेटमेंट न भेजें।"],
  ["How much does it cost?", "इसकी कीमत कितनी है?", "It depends on the amount of work. Share your requirement and we will send a clear quote, with no obligation.", "यह काम की मात्रा पर निर्भर है। अपनी ज़रूरत बताइए, हम साफ़ कोटेशन भेजेंगे, कोई बाध्यता नहीं।"],
  ["Which documents or permissions do you need?", "आपको कौन से दस्तावेज़ या अनुमतियाँ चाहिए?", "Requirements will depend on the accounting work agreed upon. Please do not send bills or sensitive documents through the website enquiry form.", "ज़रूरतें तय किए गए अकाउंटिंग काम पर निर्भर करेंगी। कृपया बिल या संवेदनशील दस्तावेज़ वेबसाइट के enquiry फ़ॉर्म से न भेजें।"],
  ["Is it a monthly or per-project engagement?", "क्या यह मासिक है या प्रोजेक्ट के अनुसार?", "The engagement can be discussed based on the scope and nature of the work.", "काम के दायरे और प्रकृति के आधार पर व्यवस्था पर चर्चा की जा सकती है।"],
];

// Form option lists: [English, Hindi]. The English value is what is submitted.
export const AC_BUSINESS_TYPES = [
  ["Trader / Wholesaler", "ट्रेडर / होलसेलर"],
  ["Retail shop", "रिटेल दुकान"],
  ["Distributor", "डिस्ट्रीब्यूटर"],
  ["Small business / Start-up", "छोटा बिज़नेस / स्टार्ट-अप"],
  ["Other", "अन्य"],
];

export const AC_SERVICE_OPTIONS = [
  ["Bookkeeping & accounting", "बुककीपिंग और अकाउंटिंग"],
  ["Tally Prime entry / maintenance", "Tally Prime एंट्री / मेंटेनेंस"],
  ["Tally setup, migration or cleanup", "Tally सेटअप, माइग्रेशन या सफ़ाई"],
  ["Monthly MIS & reconciliation", "मंथली MIS और रिकंसिलिएशन"],
  ["GST billing & data support", "GST बिलिंग और डेटा सपोर्ट"],
  ["Not sure yet", "अभी तय नहीं"],
];

export const buildAcJsonLd = (isHindi, url, siteUrl) => {
  const i = isHindi ? 1 : 0;
  const lang = isHindi ? "hi" : "en";
  return [
    {
      "@context": "https://schema.org",
      "@type": "ProfessionalService",
      name: "Mittal Collections Accounting Services",
      url,
      description: AC_DESCRIPTION[lang],
      serviceType: "Bookkeeping and accounting support",
      areaServed: [
        { "@type": "City", name: "Ghaziabad" },
        // Descriptive service area only: not an official boundary, and no address or geo data.
        { "@type": "AdministrativeArea", name: "Delhi NCR" },
        { "@type": "Country", name: "India" },
      ],
      parentOrganization: { "@type": "Organization", name: "Mittal Collections", url: siteUrl },
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: "Accounting Services",
        itemListElement: AC_SERVICES.map((s) => ({
          "@type": "Offer",
          itemOffered: { "@type": "Service", name: s.title[i] },
        })),
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: AC_FAQS.map((f) => ({
        "@type": "Question",
        name: f[i],
        acceptedAnswer: { "@type": "Answer", text: f[i + 2] },
      })),
    },
  ];
};

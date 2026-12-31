// Bulk Orders page (/bulk-orders, /hi/bulk-orders). Pure data, shared by the page (BulkOrders.jsx),
// the crawler HTML (api/render.js) and the tests. Text pairs are [English, Hindi].
// Never promise a rate, minimum quantity, stock, GST bill or delivery here: the shop confirms each on WhatsApp.
import { toWhatsAppNumber } from "../utils/whatsapp.js";

export const BULK_PATH = "/bulk-orders";
export const bulkPath = (isHindi) => (isHindi ? `/hi${BULK_PATH}` : BULK_PATH);

export const BULK_NAME = ["Bulk Orders", "बल्क ऑर्डर"];
export const BULK_TITLE = ["Bulk Orders — Blankets, Bedsheets & Comforters", "बल्क ऑर्डर — कंबल, बेडशीट और कंफर्टर"];
export const BULK_DESCRIPTION = [
  "Need blankets, bedsheets or comforters in quantity for donation, gifting or your organisation? Send Mittal Collections your bulk enquiry on WhatsApp.",
  "दान, गिफ्ट या अपनी संस्था के लिए कंबल, बेडशीट या कंफर्टर अधिक मात्रा में चाहिए? Mittal Collections को WhatsApp पर अपनी बल्क पूछताछ भेजें।",
];
export const BULK_INTRO = [
  "Need home furnishing in quantity for donation, gifting or your organisation? Choose what you need and message us on WhatsApp.",
  "दान, गिफ्ट या अपनी संस्था के लिए होम फर्निशिंग अधिक मात्रा में चाहिए? नीचे से चुनें और WhatsApp पर मैसेज भेजें।",
];

// key: also part of the GA4 event name. message: how the category is written in the WhatsApp message.
// image: slug of the category whose own photo is shown. browse: links to the matching products.
export const BULK_CATEGORIES = [
  {
    key: "blanket",
    image: "blankets",
    message: "Blankets",
    title: ["Blankets in bulk", "कंबल, अधिक मात्रा में"],
    text: ["For donation and distribution, NGOs, temples and institutions.", "दान और वितरण, NGO, मंदिर और संस्थाओं के लिए।"],
    button: ["Ask about blankets", "कंबल के लिए पूछें"],
    browse: [{ path: "blankets", label: ["See blankets", "कंबल देखें"] }],
  },
  {
    key: "bedsheet",
    image: "bedsheets",
    message: "Bedsheets",
    title: ["Bedsheets in bulk", "बेडशीट, अधिक मात्रा में"],
    text: ["For gifting, functions and institutions.", "गिफ्ट, समारोह और संस्थाओं के लिए।"],
    button: ["Ask about bedsheets", "बेडशीट के लिए पूछें"],
    browse: [{ path: "bedsheets/book-fold-packaging", label: ["See Book Fold bedsheets", "बुक फोल्ड बेडशीट देखें"] }],
  },
  {
    key: "comforter",
    image: "comforters",
    message: "Comforters",
    title: ["Comforters in bulk", "कंफर्टर, अधिक मात्रा में"],
    text: ["For gifting, distribution and the winter season.", "गिफ्ट, वितरण और सर्दी के मौसम के लिए।"],
    button: ["Ask about comforters", "कंफर्टर के लिए पूछें"],
    browse: [{ path: "comforters", label: ["See comforters", "कंफर्टर देखें"] }],
  },
  {
    key: "other",
    image: "towels",
    message: "Other home furnishing",
    title: ["Other home furnishing", "अन्य होम फर्निशिंग"],
    text: ["Towels, curtains, cushion covers or something else.", "तौलिए, पर्दे, कुशन कवर या कुछ और।"],
    button: ["Ask about other items", "अन्य सामान के लिए पूछें"],
    browse: [
      { path: "towels", label: ["Towels", "तौलिए"] },
      { path: "curtains", label: ["Curtains", "पर्दे"] },
      { path: "cushion-covers", label: ["Cushion covers", "कुशन कवर"] },
    ],
  },
];

// Shown instead of the WhatsApp button when the shop number is missing.
export const BULK_CONTACT = ["Contact us", "संपर्क करें"];

export const BULK_STEPS_HEADING = ["How it works", "कैसे काम करता है"];
export const BULK_STEPS = [
  ["Choose a category and tap its WhatsApp button.", "कैटेगरी चुनें और उसका WhatsApp बटन दबाएं।"],
  ["Fill in the quantity, your city or PIN code and the purpose, then send.", "मात्रा, अपना शहर या PIN कोड और उद्देश्य भरकर मैसेज भेजें।"],
  ["We reply on WhatsApp with the rate and availability.", "हम WhatsApp पर रेट और उपलब्धता बताएंगे।"],
];
export const BULK_NOTE = [
  "Please confirm the available colours, designs, rate, quantity and delivery with us on WhatsApp before placing an order.",
  "ऑर्डर देने से पहले उपलब्ध रंग, डिज़ाइन, रेट, मात्रा और डिलीवरी की पुष्टि WhatsApp पर कर लें।",
];

// Only PRE-FILLED: the customer completes the blanks and presses Send. null without a shop number.
export const buildBulkOrderUrl = (phone, category) => {
  const number = phone ? toWhatsAppNumber(phone) : "";
  if (!number) return null;
  const message = [
    "Namaste Mittal Collections,",
    "",
    "Mujhe bulk order ke baare mein jaankari chahiye.",
    "",
    `Category: *${category.message}*`,
    "Quantity (lagbhag): ",
    "City / PIN code: ",
    "Purpose (Donation / Gifting / Business / Other): ",
    "Naam (optional): ",
    "",
    "Kripya rate aur availability batayein. Dhanyavaad.",
  ].join("\n");
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
};

import { toWhatsAppNumber } from "./whatsapp.js";

// Bulk enquiry on WhatsApp (2026-12-31). The Bedsheets, Blankets and Comforters pages and all their
// subcategory pages have a card; product pages have a box only where bulkKindForProduct says so.
// - "donation": blankets. On product pages only the low-priced brands that people buy in quantity to
//   give away; add a brand here (lower case) to show the box on its blankets too.
// - "quilt": the Quilts (Razai) page under Blankets.
// - "gifting": bedsheets in the book-style gift box. "bedsheet": the other bedsheet pages.
// - "comforter": comforters.
const BULK_BLANKET_BRANDS = ["paris royale"];
const GIFT_BEDSHEET_SUBCATEGORY = "book-fold-packaging";

// Category -> [kind, start of the GA4 name].
const CATEGORIES = {
  bedsheets: ["bedsheet", "bulk_bedsheet"],
  blankets: ["donation", "bulk_blanket"],
  comforters: ["comforter", "bulk_comforter"],
};
// Subcategory pages whose kind is not their category's.
const SUBCATEGORY_KINDS = {
  [`bedsheets/${GIFT_BEDSHEET_SUBCATEGORY}`]: "gifting",
  "blankets/quilts-razai": "quilt",
};
// GA4 names that do not follow the rule in bulkForCollection; kept because GA4 already has clicks on them.
// "bulk_bedsheet_category" is Book Fold, which was the first bedsheet page with a card.
const SOURCES = {
  bedsheets: "bulk_bedsheet_main",
  [`bedsheets/${GIFT_BEDSHEET_SUBCATEGORY}`]: "bulk_bedsheet_category",
  "comforters/double-bed-size": "bulk_comforter_double_bed",
  "comforters/single-bed-size": "bulk_comforter_single_bed",
  "comforters/90-x-72-inches": "bulk_comforter_90x72",
  "comforters/90-x-50-inches": "bulk_comforter_90x50",
};
const PRODUCT_SOURCES = { donation: "bulk_blanket", gifting: "bulk_bedsheet", comforter: "bulk_comforter_product" };

const PURPOSE = {
  donation: "Mujhe distribution / bulk order ke liye blankets chahiye.",
  quilt: "Mujhe bulk order ke liye quilts (razai) chahiye.",
  bedsheet: "Mujhe bulk order ke liye bedsheets chahiye.",
  gifting: "Mujhe gifting / bulk order ke liye bedsheets chahiye.",
  comforter: "Mujhe bulk order ke liye comforters chahiye.",
};

// [kind, GA4 name], or [] when the page has no card. Each page has its own name, e.g.
// bulk_bedsheet_floral_bedsheets, or bulk_blanket_category for a main page.
export const bulkForCollection = (categorySlug, subcategorySlug) => {
  const entry = Object.hasOwn(CATEGORIES, categorySlug || "") && CATEGORIES[categorySlug];
  if (!entry) return [];
  const [kind, prefix] = entry;
  const page = [categorySlug, subcategorySlug].filter(Boolean).join("/");
  return [
    SUBCATEGORY_KINDS[page] || kind,
    SOURCES[page] || `${prefix}_${(subcategorySlug || "category").replaceAll("-", "_")}`,
  ];
};

export const bulkSourceForProduct = (kind) => PRODUCT_SOURCES[kind];

// null when the product has no bulk box.
export const bulkKindForProduct = (product) => {
  const categorySlug = product?.category?.slug;
  if (categorySlug === "blankets") {
    return BULK_BLANKET_BRANDS.includes((product.brand || "").trim().toLowerCase()) ? "donation" : null;
  }
  if (categorySlug === "comforters") return "comforter";
  const isGiftBedsheet =
    categorySlug === "bedsheets" && (product.subcategories || []).some((s) => s?.slug === GIFT_BEDSHEET_SUBCATEGORY);
  return isGiftBedsheet ? "gifting" : null;
};

// Only PRE-FILLED: the customer completes the quantity and city and presses Send. It promises no
// price, stock or delivery. null when no shop number is configured. label: "Product" or "Collection".
export const buildBulkEnquiryUrl = ({ phone, kind, label = "Product", name, url }) => {
  const number = phone ? toWhatsAppNumber(phone) : "";
  if (!number || !PURPOSE[kind]) return null;
  const message = [
    "Namaste Mittal Collections,",
    "",
    PURPOSE[kind],
    "",
    `${label}: *${name}*`,
    `${label} link: ${url}`,
    "Kitne piece chahiye: ",
    "City / PIN code: ",
    "",
    "Kripya rate aur availability batayein. Dhanyavaad.",
  ].join("\n");
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
};

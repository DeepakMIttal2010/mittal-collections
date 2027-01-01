import { toWhatsAppNumber } from "./whatsapp.js";

// Bulk enquiry on WhatsApp (2026-12-31). Three kinds:
// - "donation": the main Blankets page, and low-priced blankets that people buy in quantity to give away.
//   Add a brand here (lower case) to show the box on its blankets too.
// - "gifting": bedsheets in the book-style gift box, on the product pages and on that category page.
// - "comforter": the main Comforters page, its size pages and every comforter product page.
const BULK_BLANKET_BRANDS = ["paris royale"];
const GIFT_BEDSHEET_SUBCATEGORY = "book-fold-packaging";

// Category pages with a card: [kind, GA4 name]. One name per page, so that the comforter SEO review
// (2027-02-01) can tell clicks on this card from other enquiries.
const COLLECTIONS = {
  blankets: ["donation", "bulk_blanket_category"],
  [`bedsheets/${GIFT_BEDSHEET_SUBCATEGORY}`]: ["gifting", "bulk_bedsheet_category"],
  comforters: ["comforter", "bulk_comforter_category"],
  "comforters/double-bed-size": ["comforter", "bulk_comforter_double_bed"],
  "comforters/single-bed-size": ["comforter", "bulk_comforter_single_bed"],
  "comforters/90-x-72-inches": ["comforter", "bulk_comforter_90x72"],
  "comforters/90-x-50-inches": ["comforter", "bulk_comforter_90x50"],
};
const PRODUCT_SOURCES = { donation: "bulk_blanket", gifting: "bulk_bedsheet", comforter: "bulk_comforter_product" };

const PURPOSE = {
  donation: "Mujhe distribution / bulk order ke liye blankets chahiye.",
  gifting: "Mujhe gifting / bulk order ke liye bedsheets chahiye.",
  comforter: "Mujhe bulk order ke liye comforters chahiye.",
};

// [kind, GA4 name], or [] when the page has no card.
export const bulkForCollection = (categorySlug, subcategorySlug) =>
  COLLECTIONS[[categorySlug, subcategorySlug].filter(Boolean).join("/")] || [];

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

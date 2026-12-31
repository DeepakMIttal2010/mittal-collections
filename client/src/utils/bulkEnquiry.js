import { toWhatsAppNumber } from "./whatsapp.js";

// Bulk enquiry on WhatsApp (2026-12-31). Three kinds:
// - "donation": low-priced blankets that people buy in quantity to give away. Add a brand here (lower
//   case) to show the box on its blankets too.
// - "gifting": bedsheets in the book-style gift box, on the product pages and on that category page.
// - "comforter": the main Comforters page only. Its size pages and products are left alone until the
//   comforter SEO review (2027-02-01).
const BULK_BLANKET_BRANDS = ["paris royale"];
const GIFT_BEDSHEET_SUBCATEGORY = "book-fold-packaging";

const PURPOSE = {
  donation: "Mujhe distribution / bulk order ke liye blankets chahiye.",
  gifting: "Mujhe gifting / bulk order ke liye bedsheets chahiye.",
  comforter: "Mujhe bulk order ke liye comforters chahiye.",
};

export const bulkKindForCollection = (categorySlug, subcategorySlug) => {
  if (categorySlug === "bedsheets" && subcategorySlug === GIFT_BEDSHEET_SUBCATEGORY) return "gifting";
  return categorySlug === "comforters" && !subcategorySlug ? "comforter" : null;
};

// null when the product has no bulk box.
export const bulkKindForProduct = (product) => {
  const categorySlug = product?.category?.slug;
  if (categorySlug === "blankets") {
    return BULK_BLANKET_BRANDS.includes((product.brand || "").trim().toLowerCase()) ? "donation" : null;
  }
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

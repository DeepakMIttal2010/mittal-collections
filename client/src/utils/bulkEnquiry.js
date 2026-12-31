import { toWhatsAppNumber } from "./whatsapp.js";

// Bulk / distribution enquiry on WhatsApp (2026-12-31). Only for low-priced blankets that people buy in
// quantity to give away; add a brand here (lower case) to show the box on its blankets too.
const BULK_BLANKET_BRANDS = ["paris royale"];

export const isBulkEnquiryProduct = (product) =>
  product?.category?.slug === "blankets" &&
  BULK_BLANKET_BRANDS.includes((product.brand || "").trim().toLowerCase());

// Only PRE-FILLED: the customer completes the quantity and city and presses Send. It promises no
// price, stock or delivery. null when no shop number is configured.
export const buildBulkEnquiryUrl = ({ phone, name, url }) => {
  const number = phone ? toWhatsAppNumber(phone) : "";
  if (!number) return null;
  const message = [
    "Namaste Mittal Collections,",
    "",
    "Mujhe distribution / bulk order ke liye blankets chahiye.",
    "",
    `Product: *${name}*`,
    `Product link: ${url}`,
    "Kitne piece chahiye: ",
    "City / PIN code: ",
    "",
    "Kripya rate aur availability batayein. Dhanyavaad.",
  ].join("\n");
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
};

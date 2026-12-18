// MCBP Phase 1 (enquiry collection only). Keep BUSINESS_CATEGORIES in step
// with server/utils/businessEnquiryConfig.js — duplicated on purpose, there
// is no shared code between client and server in this repo.
export const BUSINESS_CATEGORIES = [
  { value: "Clothing & Fashion", hi: "कपड़े और फैशन" },
  { value: "Home Furnishing & Decor", hi: "होम फर्निशिंग और डेकोर" },
  { value: "Electronics", hi: "इलेक्ट्रॉनिक्स" },
  { value: "Food & Beverages", hi: "खाद्य और पेय" },
  { value: "Beauty & Personal Care", hi: "ब्यूटी और पर्सनल केयर" },
  { value: "Handicrafts & Gifts", hi: "हस्तशिल्प और गिफ्ट" },
  { value: "Footwear", hi: "फुटवियर" },
  { value: "Furniture", hi: "फर्नीचर" },
  { value: "Grocery", hi: "किराना" },
  { value: "Industrial Products", hi: "औद्योगिक उत्पाद" },
  { value: "Other", hi: "अन्य" },
];

export const SELLER_BUSINESS_TYPES = [
  { value: "Manufacturer", hi: "निर्माता" },
  { value: "Wholesaler", hi: "थोक व्यापारी" },
  { value: "Retailer", hi: "खुदरा विक्रेता" },
  { value: "Other", hi: "अन्य" },
];

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar",
  "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka",
  "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim",
  "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

export const ENQUIRY_TYPES = {
  WEBSITE: "WEBSITE",
  SELLER: "SELLER",
};

export const BUSINESS_BASE_PATH = "/business";

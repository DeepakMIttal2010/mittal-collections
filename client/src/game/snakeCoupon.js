// Snake offer helpers (pure, no React): the 150-point welcome offer, milestone detection, the Shop Now route.
// Nothing here is hard-coded about the coupon itself: the offer text is built ONLY from what the existing
// welcome-coupon API returns (the same source as the welcome popup and the top banner). A coupon that is
// missing, inactive or malformed gives null, which means "show no offer at all".

export const COUPON_THRESHOLD = 150;
export const MILESTONES = [50, 100, 150];
export const TERMS_PATH = "/policies/terms-and-conditions";

// Milestones passed by this score change. A new run starts again from 0 (the score goes DOWN), which is not
// a crossing, so the same thresholds are reported again in the next run -- once per run.
export function crossedMilestones(previousScore, score) {
  if (!(score > previousScore)) return [];
  return MILESTONES.filter((milestone) => previousScore < milestone && score >= milestone);
}

// The coupon API's own contract (server/models/Coupon.js): discountType is "percentage" or "flat", isActive is a
// boolean (the banner endpoint only returns active coupons), maxDiscount is a number >= 0 or null, firstOrderOnly
// is a boolean. Anything outside that is treated as malformed -> no offer; nothing is ever guessed or defaulted.
const isPlainNumber = (value) => typeof value === "number" && Number.isFinite(value);

// { code, headline } for a usable coupon, else null. Same wording as WelcomeBenefitsPopup.
export function couponOffer(coupon, isHindi) {
  if (!coupon || typeof coupon !== "object" || Array.isArray(coupon)) return null;
  if (coupon.isActive !== true) return null;
  const code = typeof coupon.code === "string" ? coupon.code.trim() : "";
  if (!code) return null;

  const type = coupon.discountType;
  if (type !== "percentage" && type !== "flat") return null;
  const value = coupon.discountValue;
  if (!isPlainNumber(value) || value <= 0) return null;
  if (type === "percentage" && value > 100) return null;

  const cap = coupon.maxDiscount;
  if (cap !== undefined && cap !== null && (!isPlainNumber(cap) || cap < 0)) return null;
  const upTo = cap ? cap : null; // 0 / null / absent = no cap line

  const firstFlag = coupon.firstOrderOnly;
  if (firstFlag !== undefined && typeof firstFlag !== "boolean") return null; // boolean or absent; null is not

  const first = firstFlag === true;

  const flat = type === "flat";
  const label = flat
    ? isHindi ? `₹${value} की छूट` : `₹${value} OFF`
    : isHindi ? `${value}% छूट` : `${value}% OFF`;

  const headline = isHindi
    ? `${first ? "आपके पहले ऑर्डर" : "आपके ऑर्डर"} पर ${label} — कोड ${code} इस्तेमाल करें${upTo ? ` (₹${upTo} तक)` : ""}`
    : `${label} on ${first ? "Your First Order" : "Your Order"} — Use code ${code}${upTo ? ` (up to ₹${upTo})` : ""}`;
  return { code, headline };
}

// Turns "ask the coupon API" into { status, coupon } and can never leave the page stuck "loading": a usable
// coupon -> ready; no coupon, { success: false }, a malformed coupon, a rejected request or an odd answer -> none.
// (getBannerCoupon itself already turns a network error into { success: false }; this is the page's own safety net.)
export async function loadCouponState(fetchCoupon) {
  const none = { status: "none", coupon: null };
  try {
    const response = await fetchCoupon();
    const coupon = response && typeof response === "object" && response.success ? response.coupon : null;
    return couponOffer(coupon, false) ? { status: "ready", coupon } : none;
  } catch {
    return none;
  }
}

// The existing site wording (footer / delivery banner) and the coupon-terms line.
export function offerDisclaimers(isHindi) {
  return isHindi
    ? {
        delivery: "फिलहाल डिलीवरी केवल उत्तर प्रदेश के चुनिंदा PIN codes पर उपलब्ध है।",
        terms: "कूपन की शर्तें चेकआउट पर लागू होंगी।",
        termsLink: "नियम और शर्तें",
      }
    : {
        delivery: "Delivery is currently available only to eligible PIN codes in Uttar Pradesh.",
        terms: "Coupon terms apply at checkout.",
        termsLink: "Terms & Conditions",
      };
}

// Where "Shop Now" goes: the bedsheets category, which exists in both languages.
export function shopDestination(isHindi) {
  return { path: isHindi ? "/hi/category/bedsheets" : "/category/bedsheets", name: "bedsheets" };
}

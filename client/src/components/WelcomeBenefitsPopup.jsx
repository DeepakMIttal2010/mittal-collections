import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  FaTimes,
  FaCheckCircle,
  FaTruck,
  FaGift,
  FaUserFriends,
  FaLock,
  FaUndoAlt,
} from "react-icons/fa";

import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { getPublicRewardsInfo } from "../services/rewardsService";
import { getSiteSettings } from "../services/settingsService";
import { getBannerCoupon } from "../services/couponService";
import { useModalA11y } from "../hooks/useModalA11y";
import { earnCopy } from "../utils/loyaltyCopy";
import { isFeedbackPath, isGamePath } from "../utils/languageFromPath";
import {
  WELCOME_DELAY_MS,
  scrolledFarEnough,
  welcomeRecentlyShown,
} from "../utils/welcomePopupTrigger";

const SHOWN_KEY = "mc_welcome_popup_shown_at";
const AUTO_CLOSE_MS = 5000;

// previewMode + onClose let AdminSettings show this exact component
// on-demand (bypassing login/suppression/timing) so an admin can see
// precisely what a customer sees, without needing to open an incognito
// window or clear localStorage.
function WelcomeBenefitsPopup({
  previewMode = false,
  previewCelebrate = false,
  onClose,
} = {}) {
  const {
    user,
    isLoggedIn,
    justLoggedIn,
    clearJustLoggedIn,
    justRegistered,
    clearJustRegistered,
  } = useAuth();
  const { t } = useLanguage();
  const { pathname } = useLocation();
  // Never over the Snake page (its controls need the screen) or the feedback form, and no use of the
  // 24h slot there either.
  const popupBlocked = !previewMode && (isGamePath(pathname) || isFeedbackPath(pathname));
  const [rewards, setRewards] = useState(null);
  const [coupon, setCoupon] = useState(null);
  const [enabled, setEnabled] = useState(true);
  const [visible, setVisible] = useState(false);
  const [entered, setEntered] = useState(false);
  const [celebrateMode, setCelebrateMode] = useState(previewCelebrate);

  useEffect(() => {
    getPublicRewardsInfo().then((response) => {
      if (response.success) setRewards(response);
    });

    getBannerCoupon().then((response) => {
      if (response.success && response.coupon) setCoupon(response.coupon);
    });

    getSiteSettings().then((response) => {
      if (response.success) {
        setEnabled(response.settings.welcomePopupEnabled !== false);
      }
    });
  }, []);

  // Just finished registering (email/password OTP verified, or a brand
  // -new Google account completed its mobile-number step) — show the
  // congratulations variant right away, ignoring the guest-only /
  // suppression rules below which are for the pre-signup pitch.
  // Never on /checkout: a customer who just signed up there came to place an order, and an
  // overlay would sit on top of it. Not on /login or /register either: signup finishes there and
  // the customer is sent on at once, and this layout-level popup would stay open over the next page
  // (e.g. /checkout). The flag stays pending and the popup shows on the next other page instead.
  // Clearing it as soon as it shows makes it once only, even after a reload.
  useEffect(() => {
    if (!justRegistered) return;
    if (pathname.startsWith("/checkout")) return;
    if (pathname.startsWith("/login") || pathname.startsWith("/register")) return;

    setCelebrateMode(true);
    setVisible(true);
    if (!previewMode) clearJustRegistered();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justRegistered, pathname]);

  // Guests only, at most once every 24 hours: registered customers already
  // know what the account offers. Opens after WELCOME_DELAY_MS on the site
  // or once the visitor has scrolled halfway down a page, whichever comes
  // first -- not 2.5s after load on top of the banners, before a first
  // -time visitor has seen any product (see utils/welcomePopupTrigger.js).
  useEffect(() => {
    if (previewMode) {
      setVisible(true);
      return;
    }

    if (popupBlocked) return;
    if (isLoggedIn || !enabled) return;
    if (welcomeRecentlyShown(localStorage.getItem(SHOWN_KEY))) return;

    let shown = false;
    const show = () => {
      if (shown) return;
      shown = true;
      setVisible(true);
      localStorage.setItem(SHOWN_KEY, String(Date.now()));
    };
    const onScroll = () => {
      const doc = document.documentElement;
      if (scrolledFarEnough(window.scrollY, doc.scrollHeight, window.innerHeight)) show();
    };

    const timer = setTimeout(show, WELCOME_DELAY_MS);
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
  }, [isLoggedIn, enabled, previewMode, popupBlocked]);

  // Clear the just-logged-in flag without showing the popup — an
  // existing account logging in isn't a new-visitor moment.
  useEffect(() => {
    if (!justLoggedIn) return;

    clearJustLoggedIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justLoggedIn]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setEntered(true), 20);
    return () => clearTimeout(timer);
  }, [visible]);

  const handleClose = () => {
    setEntered(false);
    if (celebrateMode && !previewMode) clearJustRegistered();
    setTimeout(() => {
      setVisible(false);
      onClose?.();
    }, 300);
  };

  // Auto-dismiss shortly after it finishes appearing, so it doesn't
  // block the page if the visitor doesn't interact with it. Not in
  // preview mode — an admin reviewing it wants it to stay put.
  useEffect(() => {
    if (!entered || previewMode) return;

    const timer = setTimeout(handleClose, AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entered, previewMode]);

  // Matches the early-return condition below exactly — the hook itself
  // can't be called conditionally (rules of hooks), but what counts as
  // "active" for focus-trapping purposes must track the same visibility
  // this component actually renders under.
  const panelRef = useModalA11y(visible && !!rewards && !popupBlocked, handleClose);

  if (popupBlocked || !visible || !rewards) return null;

  const discountLabel = coupon
    ? coupon.discountType === "flat"
      ? t(`₹${coupon.discountValue} OFF`, `₹${coupon.discountValue} की छूट`)
      : t(`${coupon.discountValue}% OFF`, `${coupon.discountValue}% छूट`)
    : null;

  const benefits = [
    // Only relevant right after signup — a first-order discount they can
    // use immediately, so it leads the list in celebrate mode.
    ...(celebrateMode && coupon
      ? [
          {
            icon: <FaGift />,
            text: t(
              `${discountLabel} on ${coupon.firstOrderOnly ? "Your First Order" : "Your Order"} — Use code ${coupon.code}${coupon.maxDiscount ? ` (up to ₹${coupon.maxDiscount})` : ""}`,
              `${coupon.firstOrderOnly ? "आपके पहले ऑर्डर" : "आपके ऑर्डर"} पर ${discountLabel} — कोड ${coupon.code} इस्तेमाल करें${coupon.maxDiscount ? ` (₹${coupon.maxDiscount} तक)` : ""}`,
            ),
          },
        ]
      : []),
    // No absolute percentage / "easy" claims (trust-claims audit 2026-11-24).
    { icon: <FaCheckCircle />, text: t("Genuine Products", "असली प्रोडक्ट") },
    {
      icon: <FaTruck />,
      // Not "free": the local area pays the normal order-value delivery fee
      // (utils/shipping.js), and coverage is the DELIVERY_AREAS list, not a
      // radius.
      text: t(
        "24-Hour Delivery in Selected Ghaziabad PIN Codes*",
        "गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी*",
      ),
      note: t(
        "*Subject to product availability and order confirmation. Orders confirmed later in the day may be delivered the following day.",
        "*उत्पाद की उपलब्धता और ऑर्डर की पुष्टि पर निर्भर। दिन में देर से कन्फर्म हुए ऑर्डर की डिलीवरी अगले दिन हो सकती है।",
      ),
    },
    {
      icon: <FaGift />,
      // RW-02: product value after discounts, not delivery/COD
      // (rewards/loyalty audit 2026-11-26).
      text: t(
        `${earnCopy(rewards.loyalty.earnRate).popup.en}${
          rewards.loyalty.redeemValue === 1 ? " — ₹1 = 1 Reward Point" : ""
        }`,
        `${earnCopy(rewards.loyalty.earnRate).popup.hi}${
          rewards.loyalty.redeemValue === 1 ? " — ₹1 = 1 रिवॉर्ड पॉइंट" : ""
        }`,
      ),
    },
    {
      icon: <FaUserFriends />,
      text: t(
        `Refer a Friend — get ${rewards.referral.referrerPoints} points, they get ${rewards.referral.referredPoints}`,
        `दोस्त को रेफर करें — ${rewards.referral.referrerPoints} पॉइंट्स पाएं, उन्हें ${rewards.referral.referredPoints} मिलेंगे`,
      ),
    },
    { icon: <FaLock />, text: t("Secure Payments", "सुरक्षित भुगतान") },
    { icon: <FaUndoAlt />, text: t("Returns on eligible products", "योग्य प्रोडक्ट्स पर रिटर्न") },
  ];

  return (
    <div
      className={`fixed inset-0 z-[95] flex items-center justify-center p-4 transition-opacity duration-300 ${
        entered ? "opacity-100" : "opacity-0 pointer-events-none"
      }`}
    >
      <div
        onClick={handleClose}
        className="absolute inset-0 bg-black/50"
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("Welcome Benefits", "वेलकम बेनिफिट्स")}
        tabIndex={-1}
        className={`relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden transition-all duration-300 ${
          entered ? "scale-100 translate-y-0" : "scale-95 translate-y-3"
        }`}
      >
        <div className="relative bg-gradient-to-r from-orange-600 to-amber-500 px-5 pt-5 pb-6 overflow-hidden">
          <div className="absolute -top-6 -right-8 w-32 h-32 rounded-full bg-white/10" />
          <div className="absolute -bottom-10 -left-6 w-28 h-28 rounded-full bg-white/10" />

          <button
            type="button"
            onClick={handleClose}
            aria-label={t("Close", "बंद करें")}
            className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <FaTimes className="text-sm" />
          </button>

          <span className="relative inline-flex w-9 h-9 rounded-full bg-white/20 text-white items-center justify-center text-base mb-2">
            <FaGift />
          </span>

          <h2 className="relative text-lg font-bold text-white mb-0.5">
            {celebrateMode
              ? t("🎉 Registration Successful!", "🎉 रजिस्ट्रेशन सफल हुआ!")
              : t("Welcome to Mittal Collections!", "मित्तल कलेक्शंस में आपका स्वागत है!")}
          </h2>
          <p className="relative text-xs text-amber-50">
            {celebrateMode
              ? t(
                  `Thanks for joining us${user?.name ? `, ${user.name}` : ""}! Here's what you get:`,
                  `हमसे जुड़ने के लिए धन्यवाद${user?.name ? `, ${user.name}` : ""}! ये मिलेगा आपको:`,
                )
              : t(
                  "Here's what you get when you shop with us:",
                  "हमसे शॉपिंग करने पर आपको ये मिलता है:",
                )}
          </p>
        </div>

        <div className="px-5 pt-4 pb-5">
          <ul className="space-y-2 mb-4">
            {benefits.map((b, i) => (
              <li key={i} className="flex items-center gap-2.5">
                <span className="w-7 h-7 shrink-0 rounded-full bg-orange-50 text-orange-600 flex items-center justify-center text-sm">
                  {b.icon}
                </span>
                <span className="text-xs text-slate-700">
                  {b.text}
                  {b.note && <span className="block text-[11px] leading-snug text-slate-500 mt-0.5">{b.note}</span>}
                </span>
              </li>
            ))}
          </ul>

          <Link
            to={celebrateMode ? "/" : isLoggedIn ? "/account" : "/register"}
            onClick={handleClose}
            className="block text-center bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-700 hover:to-amber-600 text-white text-sm font-semibold rounded-full py-2.5 transition-colors"
          >
            {celebrateMode
              ? t("Start Shopping", "शॉपिंग शुरू करें")
              : isLoggedIn
                ? t("See My Rewards", "मेरे रिवॉर्ड देखें")
                : t("Sign Up & Start Earning", "साइन अप करें और कमाना शुरू करें")}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default WelcomeBenefitsPopup;

import { useEffect, useState } from "react";
import { imgUrl } from "../../services/api";
import { Link, useNavigate } from "react-router-dom";
import { FaTimes, FaPlus, FaMinus, FaLock, FaGift, FaTags } from "react-icons/fa";

import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { localizeSize } from "../../utils/localizeSize";
import { useHindiLinks } from "../../utils/hindiPath";
import { getPublicRewardsInfo } from "../../services/rewardsService";
import { getSiteSettings } from "../../services/settingsService";
import { handleImageError } from "../../utils/imageFallback";
import { cartPointsPreview } from "../../utils/cartNotices";
import { useModalA11y } from "../../hooks/useModalA11y";
import { trackViewCart } from "../../utils/analytics";

function CartDrawer() {
  const navigate = useNavigate();
  const { isLoggedIn } = useAuth();
  const { t, language } = useLanguage();
  // no /hi URL for this page -- links follow the chosen language
  const isHindi = useHindiLinks();
  const {
    cartItems,
    increaseQty,
    decreaseQty,
    removeFromCart,
    totalItems,
    totalPrice,
    bundleInfo,
    isCartOpen,
    closeCart,
  } = useCart();
  // Unlike QuickViewModal (mounted only while open), this drawer is
  // always mounted and toggles via translate-x — `active` must track
  // isCartOpen itself so the trap engages/disengages each time it's
  // actually shown, not just once on first mount.
  const panelRef = useModalA11y(isCartOpen, closeCart);

  // GA4 view_cart once each time the drawer opens with something in it.
  // The effect depends on isCartOpen only, so it runs when the drawer opens
  // or closes -- never on a re-render or a quantity change while it stays
  // open -- and fires only for the opening (S1b).
  useEffect(() => {
    if (isCartOpen && cartItems.length > 0) {
      trackViewCart(cartItems, totalPrice);
    }
    // The cart contents are read at the moment the drawer opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCartOpen]);

  const [earnRate, setEarnRate] = useState(null);
  const [freeShippingThreshold, setFreeShippingThreshold] = useState(499);

  useEffect(() => {
    getPublicRewardsInfo().then((response) => {
      if (response.success) setEarnRate(response.loyalty.earnRate);
    });

    getSiteSettings().then((response) => {
      if (response.success) {
        setFreeShippingThreshold(response.settings.freeShippingThreshold ?? 499);
      }
    });
  }, []);

  // RW-01: after the bundle discount, same as the cart page, checkout and
  // the server (rewards/loyalty audit 2026-11-26).
  const pointsPreview = cartPointsPreview({
    subtotal: totalPrice,
    bundleDiscount: bundleInfo.discountAmount,
    earnRate,
  });

  const handleCheckout = () => {
    closeCart();
    navigate(isLoggedIn ? "/checkout" : "/login?redirect=/checkout");
  };

  const remaining = Math.max(freeShippingThreshold - totalPrice, 0);
  const progressPct = Math.min(
    (totalPrice / freeShippingThreshold) * 100,
    100,
  );

  return (
    <>
      <div
        onClick={closeCart}
        className={`fixed inset-0 bg-black/40 z-[100] transition-opacity ${
          isCartOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("Cart", "कार्ट")}
        tabIndex={-1}
        className={`fixed top-0 right-0 h-full w-[88%] max-w-sm bg-white z-[101] shadow-xl flex flex-col transition-transform duration-300 ${
          isCartOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200">
          <h2 className="text-xl font-bold text-slate-900">
            {t("Cart", "कार्ट")}
            {totalItems > 0 && (
              <sup className="ml-1 text-sm font-semibold">{totalItems}</sup>
            )}
          </h2>

          <button
            type="button"
            onClick={closeCart}
            aria-label={t("Close cart", "कार्ट बंद करें")}
            className="w-9 h-9 rounded-full border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800"
          >
            <FaTimes />
          </button>
        </div>

        {cartItems.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 px-6 text-center">
            <p className="text-slate-500">{t("Your cart is empty.", "आपका कार्ट खाली है।")}</p>
            <Link
              to={isHindi ? "/hi" : "/"}
              onClick={closeCart}
              className="bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-6 py-3 transition-colors"
            >
              {t("Continue Shopping", "शॉपिंग जारी रखें")}
            </Link>
          </div>
        ) : (
          <>
            <div className="px-6 py-4 border-b border-slate-100">
              <p className="text-sm text-slate-700">
                {remaining === 0 ? (
                  <span className="font-medium">
                    {t("You are eligible for free shipping!", "आप फ्री शिपिंग के लिए योग्य हैं!")}
                  </span>
                ) : (
                  <>
                    {t(`Add ₹${remaining} more for `, `और ₹${remaining} जोड़ें, `)}
                    <span className="font-semibold">
                      {t("free shipping", "फ्री शिपिंग पाने के लिए")}
                    </span>
                  </>
                )}
              </p>
              <div className="h-1.5 bg-slate-200 rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-slate-900 transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 divide-y divide-slate-100">
              {cartItems.map((item) => (
                <div key={item._id} className="flex gap-4 py-4">
                  <img
                    src={imgUrl(item.image, "w_200,q_auto,f_auto")}
                    alt={t(item.name, item.nameHi)}
                    className="w-20 h-20 object-cover rounded-lg shrink-0"
                    onError={handleImageError}
                  />

                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-800 line-clamp-2">
                      {t(item.name, item.nameHi)}
                    </p>
                    {item.selectedSize && (
                      <p className="text-xs text-slate-400">
                        {t("Size", "साइज़")}: {localizeSize(item.selectedSize, language === "hi")}
                      </p>
                    )}
                    <p className="text-sm text-slate-500 mt-1">
                      ₹{item.price}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeFromCart(item._id)}
                      className="text-xs underline text-slate-500 mt-2"
                    >
                      {t("Remove", "हटाएं")}
                    </button>
                  </div>

                  <div className="flex flex-col items-center gap-1 border border-slate-200 rounded-lg h-fit px-1.5 py-1">
                    {/* w-9 h-9 (36px) explicit touch target -- was p-1
                        around a text-xs icon (~20x20px), well under the
                        ~32px floor, on the core mobile purchase flow
                        (2026-10-05 mobile CSS audit). Explicit width/
                        height is more reliable here than padding math
                        against the icon's own font metrics. */}
                    <button
                      type="button"
                      onClick={() => increaseQty(item._id)}
                      className="w-9 h-9 flex items-center justify-center text-xs text-slate-600 hover:text-slate-900"
                    >
                      <FaPlus />
                    </button>
                    <span className="text-sm font-medium">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => decreaseQty(item._id)}
                      className="w-9 h-9 flex items-center justify-center text-xs text-slate-600 hover:text-slate-900"
                    >
                      <FaMinus />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50">
              <p className="text-xs text-slate-500 mb-3">
                {t(
                  "Tax included. Shipping calculated at checkout.",
                  "टैक्स शामिल है। शिपिंग चेकआउट पर calculate होगी।",
                )}
              </p>

              {/* Cart.jsx's full-page summary already shows this same
                  bundleInfo.eligible state as a prominent "Extra X% OFF
                  Applied!" banner -- this drawer previously showed only
                  a plain Subtotal with no mention of it at all, so a
                  customer who unlocked the discount and checks out
                  straight from here never saw it confirmed anywhere
                  before landing on Checkout. Compact version of the
                  same message, not the full missing-category nudge --
                  that's better suited to the full cart page's more
                  spacious layout. */}
              {bundleInfo.eligible && (
                <div className="flex items-center gap-1.5 text-indigo-700 text-xs font-semibold mb-2">
                  <FaTags className="text-[10px]" />
                  {t(
                    `Extra ${bundleInfo.discountPercent}% OFF applied!`,
                    `अतिरिक्त ${bundleInfo.discountPercent}% छूट लागू हुई!`,
                  )}
                </div>
              )}

              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-slate-800">
                  {t("Subtotal", "सबटोटल")}
                </span>
                <span className="font-bold text-lg text-slate-900">
                  ₹{totalPrice}
                </span>
              </div>

              <p className="flex items-center gap-1.5 text-xs text-amber-700 mb-4 min-h-[1em]">
                {pointsPreview > 0 && (
                  <>
                    <FaGift />
                    {t(
                      `You'll earn ${pointsPreview} loyalty points on this order`,
                      `इस ऑर्डर पर आपको ${pointsPreview} लॉयल्टी पॉइंट्स मिलेंगे`,
                    )}
                  </>
                )}
              </p>

              <button
                type="button"
                onClick={handleCheckout}
                className="flex items-center justify-center gap-2 w-full bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full py-3.5 transition-colors"
              >
                <FaLock className="text-xs" />
                {t("Check out", "चेकआउट करें")}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

export default CartDrawer;

import { FaShoppingCart } from "react-icons/fa";
import { useCart } from "../../context/CartContext";
import { useLanguage } from "../../context/LanguageContext";
import { merchandiseAfterBundle } from "../../utils/cartNotices";

// Shown on /login and /register when the shopper was sent there by
// "Check out" (checkout login audit S1, 2026-12-14): says why they have to
// log in and that their cart is safe. The amount is the merchandise total
// after any bundle discount -- the same figure checkout and the loyalty
// points preview use (RW-01). Delivery and COD charges are never included;
// they are worked out on the checkout page.
function CheckoutLoginNotice() {
  const { totalItems, totalPrice, bundleInfo } = useCart();
  const { t } = useLanguage();

  if (!totalItems) return null;

  const discount = bundleInfo?.eligible ? bundleInfo.discountAmount || 0 : 0;
  const amount = merchandiseAfterBundle({ subtotal: totalPrice, bundleDiscount: discount });
  const itemsLabel = t(
    `${totalItems} ${totalItems === 1 ? "item" : "items"}`,
    `${totalItems} आइटम`,
  );

  return (
    <div
      data-testid="checkout-login-notice"
      className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-slate-800"
    >
      <p className="font-semibold">
        {t("Log in to place your order", "ऑर्डर पूरा करने के लिए लॉगिन करें")}
      </p>
      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-700">
        <FaShoppingCart className="text-amber-600" aria-hidden="true" />
        {t("Your cart is saved:", "आपका कार्ट सेव है:")} {itemsLabel} · ₹{amount}
        {discount > 0 && (
          <span className="text-indigo-700">
            {t(
              `(after ${bundleInfo.discountPercent}% bundle discount)`,
              `(${bundleInfo.discountPercent}% बंडल छूट के बाद)`,
            )}
          </span>
        )}
      </p>
    </div>
  );
}

export default CheckoutLoginNotice;

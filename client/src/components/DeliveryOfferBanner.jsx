import { useState } from "react";
import { FaTimes } from "react-icons/fa";

import { useIsGhaziabadVisitor } from "../hooks/useIsGhaziabadVisitor";
import { useLanguage } from "../context/LanguageContext";

const DISMISS_KEY = "mc_delivery_banner_dismissed";

function DeliveryOfferBanner() {
  const isGhaziabad = useIsGhaziabadVisitor();
  const { t } = useLanguage();
  const [dismissed, setDismissed] = useState(
    () => sessionStorage.getItem(DISMISS_KEY) === "1",
  );

  const handleDismiss = () => {
    sessionStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  };

  const handleCheckArea = (e) => {
    e.preventDefault();
    document
      .getElementById("delivery-areas")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (dismissed) return null;

  return (
    <div className="relative bg-gradient-to-r from-orange-600 to-amber-500 text-white text-sm font-semibold">
      <div className="max-w-7xl mx-auto px-10 py-2 flex items-center justify-center gap-2 text-center flex-wrap">
        <span className="shrink-0">🚚</span>
        {isGhaziabad ? (
          <>
            <span>
              <strong>{t("FAST DELIVERY within 24 Hours", "24 घंटे में तेज़ डिलीवरी")}</strong>{" "}
              {/* The area list is the part that pushed this to 3 wrapped
                  lines on a phone-width screen, eating real above-the-fold
                  space before anything else on the page — "Check your
                  area" already covers the same information on tap, so
                  mobile only gets the headline + that link. */}
              <span className="hidden sm:inline">
                {t(
                  "— Ghaziabad*: Vasundhara, Vaishali, Indirapuram & आसपास",
                  "— गाज़ियाबाद*: वसुंधरा, वैशाली, इंदिरापुरम & आसपास",
                )}
              </span>
            </span>
            <a
              href="#delivery-areas"
              onClick={handleCheckArea}
              className="underline underline-offset-2 whitespace-nowrap hover:text-amber-100 transition-colors"
            >
              {t("Check your area →", "अपना क्षेत्र जांचें →")}
            </a>
          </>
        ) : (
          <span>
            {/* Below sm: one short line (36px, the same height as the old strip -- a longer text wrapped to 84px
                on a phone) that still says delivery is limited to UP; sm and up: the full sentence (copy for
                visitors from outside UP, 2026-12-17). Browse, not shop: orders stay UP-only. */}
            <strong className="sm:hidden">
              {t(
                "Browse anywhere · Delivery in UP",
                "भारत में कहीं से भी देखें · डिलीवरी: UP",
              )}
            </strong>
            <strong className="hidden sm:inline">
              {t(
                "Browse our collection from anywhere in India",
                "भारत में कहीं से भी हमारा कलेक्शन देखें",
              )}
            </strong>{" "}
            <span className="hidden sm:inline">
              {t(
                "— delivery currently to eligible Uttar Pradesh PIN codes.",
                "— फिलहाल डिलीवरी उत्तर प्रदेश के योग्य PIN codes पर उपलब्ध है।",
              )}
            </span>
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label={t("Dismiss", "बंद करें")}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/80 hover:text-white"
      >
        <FaTimes />
      </button>
    </div>
  );
}

export default DeliveryOfferBanner;

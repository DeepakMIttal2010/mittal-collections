import { Link, Outlet, useLocation } from "react-router-dom";

import "./acc-theme.css";
import { useLanguage } from "../context/LanguageContext";
import AcBackToTop from "./AcBackToTop";
import { isHindiPath } from "../utils/hindiPath";
import AcVisitTracker from "./AcVisitTracker";

// Self-contained shell for /accounting-services and /hi/accounting-services: no shop header,
// promo bars, footer, cart, login or floating widgets (same idea as the IT Services site and the
// CS Geetika site). The language toggle only sets the language; AccountingServices.jsx moves to
// the other URL, as on the other bilingual pages.
function AccountingLayout() {
  const { t, language, setLanguage } = useLanguage();
  const { pathname } = useLocation();
  const isHindi = isHindiPath(pathname);
  const home = isHindi ? "/hi/accounting-services" : "/accounting-services";

  return (
    <div className="acc-site min-h-screen flex flex-col">
      <a href="#acc-main" className="acc-skip">{t("Skip to content", "मुख्य सामग्री पर जाएँ")}</a>
      {/* Two-tier header. Row 1 (white) carries the Mittal Collections wordmark exactly as the shop header
          writes it, plus this service's own tagline. Row 2 (navy) names the service and holds ITS OWN
          navigation. No shop navigation, cart, search or promo bars. The wordmark markup is deliberately
          written here and not shared with the shop or IT Services, so each module stays independent. */}
      <header className="sticky top-0 z-40">
        <div className="bg-white border-b border-slate-100">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
            <Link to={home} className="shrink-0" aria-label="Mittal Collections Accounting Services">
              <span className="block text-base sm:text-2xl font-bold sm:tracking-wide text-slate-800 whitespace-nowrap">
                MITTAL <span className="text-amber-700">COLLECTIONS</span>
              </span>
              <span className="hidden sm:block text-xs italic text-amber-800 tracking-wide whitespace-nowrap -mt-0.5">
                {t("Clarity in Accounts. Confidence in Business.", "खातों में स्पष्टता। बिज़नेस में भरोसा।")}
              </span>
            </Link>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <div className="acc-lang flex rounded-md border border-slate-300 overflow-hidden text-xs font-semibold" role="group" aria-label="Language">
                <button type="button" className="px-2.5 py-1.5" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
                <button type="button" className="px-2.5 py-1.5" aria-pressed={language === "hi"} onClick={() => setLanguage("hi")}>हिं</button>
              </div>
              <a href="#enquiry" className="acc-cta-btn hidden sm:inline-block rounded-lg px-4 py-2 text-sm whitespace-nowrap">
                {t("Send Enquiry", "पूछताछ भेजें")}
              </a>
            </div>
          </div>
        </div>

        <div className="bg-[var(--acc-navy)]">
          <nav className="acc-nav max-w-6xl mx-auto px-3 sm:px-6 flex items-center gap-5 sm:gap-7 overflow-x-auto whitespace-nowrap" aria-label="Main">
            <Link to={home} className="acc-service-label shrink-0">{t("Accounting Services", "अकाउंटिंग सर्विसेज़")}</Link>
            <span className="acc-nav-sep shrink-0" aria-hidden="true" />
            <a href="#ac-services-h" className="acc-navlink shrink-0">{t("Services", "सेवाएँ")}</a>
            <a href="#ac-process-h" className="acc-navlink shrink-0">{t("How It Works", "यह कैसे काम करता है")}</a>
            <a href="#ac-faq-h" className="acc-navlink shrink-0">{t("FAQ", "सवाल-जवाब")}</a>
          </nav>
        </div>
      </header>

      <AcVisitTracker />
      <main id="acc-main" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>

      <footer className="acc-footer">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 text-sm space-y-3">
          <p className="text-base text-white font-semibold">
            Mittal Collections <span className="text-[var(--acc-teal-light)]">· Accounting Services</span>
          </p>
          <p>{t("Accounting & Bookkeeping for Small Businesses", "छोटे बिज़नेस के लिए अकाउंटिंग और बुककीपिंग")}</p>
          <p>{t("Bookkeeping and accounting support. Not a CA firm.", "बुककीपिंग और अकाउंटिंग सपोर्ट। CA फ़र्म नहीं।")}</p>
          <p className="flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/policies/privacy-policy" className="underline underline-offset-2">
              {t("Privacy Policy", "प्राइवेसी पॉलिसी")}
            </Link>
            <Link to={isHindi ? "/hi" : "/"} className="underline underline-offset-2">
              {t("Mittal Collections home furnishing store →", "मित्तल कलेक्शंस होम फर्निशिंग स्टोर →")}
            </Link>
          </p>
          <p className="text-xs text-slate-400">
            {t(
              `© ${new Date().getFullYear()} Mittal Collections. All Rights Reserved.`,
              `© ${new Date().getFullYear()} मित्तल कलेक्शंस। सर्वाधिकार सुरक्षित।`,
            )}
          </p>
        </div>
      </footer>
      <AcBackToTop label={t("Back to top", "ऊपर जाएँ")} />
    </div>
  );
}

export default AccountingLayout;

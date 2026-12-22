import { Link, Outlet, useLocation } from "react-router-dom";

import "./acc-theme.css";
import { useLanguage } from "../context/LanguageContext";
import AcBackToTop from "./AcBackToTop";
import { isHindiPath } from "../utils/hindiPath";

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
      <header className="sticky top-0 z-40 bg-[var(--acc-navy)] border-b border-white/10">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-2 sm:gap-3">
          <Link to={home} className="flex items-center gap-2 sm:gap-3 shrink-0" aria-label="Mittal Collections Accounting Services">
            <span
              aria-hidden="true"
              className="acc-mark grid place-items-center shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-lg text-sm font-bold max-[349px]:hidden"
            >
              MC
            </span>
            <span className="leading-tight">
              <span className="block whitespace-nowrap text-sm sm:text-base font-semibold text-white">Mittal Collections</span>
              <span className="block whitespace-nowrap text-[11px] sm:text-xs text-[var(--acc-teal-light)]">Accounting Services</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6" aria-label="Main">
            <a href="#ac-services-h" className="acc-navlink">{t("Services", "सेवाएँ")}</a>
            <a href="#ac-process-h" className="acc-navlink">{t("How It Works", "यह कैसे काम करता है")}</a>
            <a href="#ac-faq-h" className="acc-navlink">{t("FAQ", "सवाल-जवाब")}</a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <div className="acc-lang flex rounded-md border border-white/20 overflow-hidden text-xs font-semibold" role="group" aria-label="Language">
              <button type="button" className="px-2 sm:px-2.5 py-1.5" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
              <button type="button" className="px-2 sm:px-2.5 py-1.5" aria-pressed={language === "hi"} onClick={() => setLanguage("hi")}>हिं</button>
            </div>
            <a href="#enquiry" className="acc-cta-btn inline-block rounded-lg px-2.5 sm:px-4 py-2 text-xs sm:text-sm whitespace-nowrap">
              {t("Send Enquiry", "पूछताछ भेजें")}
            </a>
          </div>
        </div>
      </header>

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

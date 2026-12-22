import { Link, Outlet, useLocation } from "react-router-dom";

import "./it-theme.css";
import { useLanguage } from "../context/LanguageContext";
import { isHindiPath } from "../utils/hindiPath";
import { IT_PRIVACY_POLICY_PATH } from "../config/itServices";
import ItVisitTracker from "./ItVisitTracker";
import ItBackToTop from "./ItBackToTop";

// Self-contained shell for /it-services and /hi/it-services: no shop header,
// promo bars, footer, cart, login or floating widgets (same idea as the CS
// Geetika site). Language toggle only sets the language; ITServices.jsx moves
// to the other URL, as on the other bilingual pages.
function ITLayout() {
  const { t, language, setLanguage } = useLanguage();
  const { pathname } = useLocation();
  const isHindi = isHindiPath(pathname);
  const home = isHindi ? "/hi/it-services" : "/it-services";

  return (
    <div className="it-site min-h-screen flex flex-col">
      <a href="#it-main" className="it-skip">{t("Skip to content", "मुख्य सामग्री पर जाएँ")}</a>
      <header className="sticky top-0 z-40 bg-[var(--it-navy)] border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <Link to={home} className="flex items-center gap-2 sm:gap-3 min-w-0" aria-label="Mittal Collections IT Services">
            <span
              aria-hidden="true"
              className="it-mark grid place-items-center shrink-0 w-9 h-9 rounded-lg text-sm font-bold"
            >
              MC
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block text-sm sm:text-base font-semibold text-white">Mittal Collections</span>
              <span className="block text-[11px] sm:text-xs text-teal-300">IT Services</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6" aria-label="Main">
            <a href="#services-h" className="it-navlink">{t("Services", "सेवाएँ")}</a>
            <a href="#process-h" className="it-navlink">{t("How We Work", "हम कैसे काम करते हैं")}</a>
            <a href="#faq-h" className="it-navlink">{t("FAQ", "सवाल-जवाब")}</a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="it-lang flex rounded-md border border-white/20 overflow-hidden text-xs font-semibold" role="group" aria-label="Language">
              <button type="button" className="px-2.5 py-1.5" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
              <button type="button" className="px-2.5 py-1.5" aria-pressed={language === "hi"} onClick={() => setLanguage("hi")}>हिं</button>
            </div>
            <a href="#enquiry" className="it-quote-btn inline-block rounded-lg px-3 sm:px-4 py-2 text-xs sm:text-sm whitespace-nowrap">
              {t("Get a Quote", "कोटेशन पाएँ")}
            </a>
          </div>
        </div>
      </header>

      <ItVisitTracker />
      <main id="it-main" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>

      <footer className="it-footer">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 text-sm space-y-3">
          <p className="text-base text-white font-semibold">
            Mittal Collections <span className="text-teal-300">· IT Services</span>
          </p>
          <p>{t("Technology Solutions for Businesses", "बिज़नेस के लिए टेक्नोलॉजी सॉल्यूशंस")}</p>
          <p className="flex flex-wrap gap-x-5 gap-y-2">
            <Link to={IT_PRIVACY_POLICY_PATH} className="underline underline-offset-2">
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
      <ItBackToTop label={t("Back to top", "ऊपर जाएँ")} />
    </div>
  );
}

export default ITLayout;

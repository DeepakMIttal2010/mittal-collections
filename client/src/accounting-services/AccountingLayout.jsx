import { useEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";

import "./acc-theme.css";
import { useLanguage } from "../context/LanguageContext";
import AcBackToTop from "./AcBackToTop";
import { AC_PRIVACY_PATH } from "../config/acPaths";
import { useHindiLinks } from "../utils/hindiPath";
import AcVisitTracker from "./AcVisitTracker";

const HASH_WAIT_MS = 5000;

// Self-contained shell for /accounting-services, /hi/accounting-services and the privacy page: no shop header,
// promo bars, footer, cart, login or floating widgets (same idea as the IT Services site and the
// CS Geetika site). The language toggle only sets the language; AccountingServices.jsx moves to
// the other URL, as on the other bilingual pages.
function AccountingLayout() {
  const { t, language, setLanguage } = useLanguage();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  // The URL decides on the two bilingual pages; the chosen language does on the privacy page (one URL for both).
  const isHindi = useHindiLinks();
  const home = isHindi ? "/hi/accounting-services" : "/accounting-services";

  // The sections are on the service page. There these are plain #anchors; from the privacy page they
  // lead back to the service page, without a full reload.
  const onPrivacyPage = pathname.replace(/\/$/, "") === AC_PRIVACY_PATH;
  const section = (id) => (onPrivacyPage ? `${home}#${id}` : `#${id}`);
  const goToSection = (e) => {
    if (!onPrivacyPage || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    navigate(e.currentTarget.getAttribute("href"));
  };

  // Wordmark and service label: already on the service page, a plain link to the same URL would not scroll,
  // so go to the top and drop the #section. From the privacy page the link navigates normally.
  const goTop = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || pathname.replace(/\/+$/, "") !== home) return;
    e.preventDefault();
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  };

  // Arriving with a #section: the page chunk may still be loading, so wait for the section to exist.
  useEffect(() => {
    const id = hash.slice(1);
    if (!id) return undefined;
    const giveUpAt = Date.now() + HASH_WAIT_MS;
    let raf = requestAnimationFrame(function look() {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView();
      else if (Date.now() < giveUpAt) raf = requestAnimationFrame(look);
    });
    return () => cancelAnimationFrame(raf);
    // Path changes only: same-page #anchors are handled by the browser.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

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
            <Link to={home} onClick={goTop} className="shrink-0" aria-label="Mittal Collections Accounting Services">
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
              <a href={section("enquiry")} onClick={goToSection} className="acc-cta-btn hidden sm:inline-block rounded-lg px-4 py-2 text-sm whitespace-nowrap">
                {t("Send Enquiry", "पूछताछ भेजें")}
              </a>
            </div>
          </div>
        </div>

        <div className="bg-[var(--acc-navy)]">
          <nav className="acc-nav max-w-6xl mx-auto px-3 sm:px-6 flex items-center gap-5 sm:gap-7 overflow-x-auto whitespace-nowrap" aria-label="Main">
            <Link to={home} onClick={goTop} className="acc-service-label shrink-0">{t("Accounting Services", "अकाउंटिंग सर्विसेज़")}</Link>
            <span className="acc-nav-sep shrink-0" aria-hidden="true" />
            <a href={section("ac-services-h")} onClick={goToSection} className="acc-navlink shrink-0">{t("Services", "सेवाएँ")}</a>
            <a href={section("ac-process-h")} onClick={goToSection} className="acc-navlink shrink-0">{t("How It Works", "यह कैसे काम करता है")}</a>
            <a href={section("ac-faq-h")} onClick={goToSection} className="acc-navlink shrink-0">{t("FAQ", "सवाल-जवाब")}</a>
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
            <Link to={AC_PRIVACY_PATH} className="underline underline-offset-2">
              {t("Privacy Policy", "प्राइवेसी पॉलिसी")}
            </Link>
            <Link to={isHindi ? "/hi" : "/"} reloadDocument className="underline underline-offset-2">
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

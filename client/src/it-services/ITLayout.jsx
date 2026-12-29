import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { FaBars, FaTimes } from "react-icons/fa";

import "./it-theme.css";
import { useLanguage } from "../context/LanguageContext";
import { useHindiLinks } from "../utils/hindiPath";
import { IT_PRIVACY_POLICY_PATH } from "../config/itServices";
import ItVisitTracker from "./ItVisitTracker";
import ItBackToTop from "./ItBackToTop";

// Every item points at a section id that exists on pages/ITServices.jsx (a test checks each one).
const NAV_ITEMS = [
  { id: "services-h", en: "Services", hi: "सेवाएँ" },
  { id: "tech-h", en: "Technology", hi: "तकनीक" },
  { id: "process-h", en: "How We Work", hi: "हम कैसे काम करते हैं" },
  { id: "work-h", en: "Our Work", hi: "हमारा काम" },
  { id: "faq-h", en: "FAQ", hi: "सवाल-जवाब" },
  { id: "enquiry", en: "Contact", hi: "संपर्क करें" },
];
const HASH_WAIT_MS = 5000;

// Scrolls to a section and moves keyboard focus there. The sections carry scroll-mt classes, so the
// sticky header never covers the heading. False when the section is not on this page.
const showSection = (id, smooth) => {
  const el = document.getElementById(id);
  if (!el) return false;
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: smooth && !reduceMotion ? "smooth" : "auto", block: "start" });
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  return true;
};

// Self-contained shell for /it-services, /hi/it-services and the IT privacy policy: no shop header,
// promo bars, footer, cart, login or floating widgets (same idea as the CS
// Geetika site). Language toggle only sets the language; ITServices.jsx moves
// to the other URL, as on the other bilingual pages.
function ITLayout() {
  const { t, language, setLanguage } = useLanguage();
  const { pathname, hash } = useLocation();
  // URL decides on the bilingual main pages; the chosen language does on the policy (one URL for both).
  const isHindi = useHindiLinks();
  const home = isHindi ? "/hi/it-services" : "/it-services";
  const sectionUrl = (id) => `${home}#${id}`;

  // Remembered with the URL it was opened on, so moving to another page closes the menu.
  const [openPath, setOpenPath] = useState(null);
  const menuOpen = openPath === pathname;
  const headerRef = useRef(null);
  const menuBtnRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setOpenPath(null);
      menuBtnRef.current?.focus();
    };
    const onDown = (e) => {
      if (!headerRef.current?.contains(e.target)) setOpenPath(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [menuOpen]);

  // Arriving with a #section (from the policy page, or a shared link): the page chunk may still be
  // loading, so wait for the section to exist.
  useEffect(() => {
    const id = hash.slice(1);
    if (!id) return undefined;
    const giveUpAt = Date.now() + HASH_WAIT_MS;
    let raf = requestAnimationFrame(function look() {
      if (!showSection(id, false) && Date.now() < giveUpAt) raf = requestAnimationFrame(look);
    });
    return () => cancelAnimationFrame(raf);
    // Path changes only: same-page clicks are handled by goTo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // On the IT page itself: smooth scroll, hash kept in the address bar. From the policy page the
  // section is not here, so the link navigates normally and the effect above finishes the job.
  const goTo = (e, id) => {
    setOpenPath(null);
    if (e.ctrlKey || e.metaKey || e.shiftKey || !showSection(id, true)) return;
    e.preventDefault();
    window.history.replaceState(window.history.state, "", `#${id}`);
  };

  // Wordmark and service label: already on the IT page, a plain link to the same URL would not scroll,
  // so go to the top and drop the #section. From the policy page the link navigates normally.
  const goTop = (e) => {
    setOpenPath(null);
    if (e.ctrlKey || e.metaKey || e.shiftKey || pathname.replace(/\/+$/, "") !== home) return;
    e.preventDefault();
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  };

  return (
    <div className="it-site min-h-screen flex flex-col">
      <a href="#it-main" className="it-skip">{t("Skip to content", "मुख्य सामग्री पर जाएँ")}</a>
      {/* Two-tier header, same structure as the Accounting Services page: the white row has the Mittal Collections
          wordmark, language toggle and quote button; the navy row names the service and holds ITS OWN navigation.
          Written here, not shared with the shop or the other services, so each module stays independent. */}
      <header ref={headerRef} className="sticky top-0 z-40">
        <div className="bg-white border-b border-slate-100">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
            <Link to={home} onClick={goTop} className="shrink-0" aria-label="Mittal Collections IT Services">
              <span className="block text-base sm:text-2xl font-bold sm:tracking-wide text-slate-800 whitespace-nowrap">
                MITTAL <span className="text-amber-700">COLLECTIONS</span>
              </span>
              <span className="hidden sm:block text-xs italic text-amber-800 tracking-wide whitespace-nowrap -mt-0.5">
                {t("Technology Solutions for Businesses", "बिज़नेस के लिए टेक्नोलॉजी सॉल्यूशंस")}
              </span>
            </Link>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <div className="it-lang flex rounded-md border border-slate-300 overflow-hidden text-xs font-semibold" role="group" aria-label="Language">
                <button type="button" className="px-2.5 py-1.5" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
                <button type="button" className="px-2.5 py-1.5" aria-pressed={language === "hi"} onClick={() => setLanguage("hi")}>हिं</button>
              </div>
              <Link to={sectionUrl("enquiry")} onClick={(e) => goTo(e, "enquiry")} className="it-quote-btn hidden sm:inline-block rounded-lg px-4 py-2 text-sm whitespace-nowrap">
                {t("Get a Quote", "कोटेशन पाएँ")}
              </Link>
            </div>
          </div>
        </div>

        <div className="bg-[var(--it-navy)]">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 flex items-center gap-3 lg:gap-7">
            <Link to={home} onClick={goTop} className="it-service-label shrink-0">{t("IT Services", "आईटी सर्विसेज़")}</Link>
            <span className="it-nav-sep hidden lg:block shrink-0" aria-hidden="true" />
            <nav className="hidden lg:flex items-center gap-7" aria-label="Main">
              {NAV_ITEMS.map((item) => (
                <Link key={item.id} to={sectionUrl(item.id)} onClick={(e) => goTo(e, item.id)} className="it-navlink">
                  {t(item.en, item.hi)}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2 lg:hidden">
              {/* Phones: the white row has no room for the quote button, so it sits beside the menu button. */}
              <Link to={sectionUrl("enquiry")} onClick={(e) => goTo(e, "enquiry")} className="it-quote-btn sm:hidden rounded-lg px-3 py-2 text-xs whitespace-nowrap">
                {t("Get a Quote", "कोटेशन पाएँ")}
              </Link>
              <button
                ref={menuBtnRef}
                type="button"
                className="it-menu-btn inline-grid my-1.5"
                aria-expanded={menuOpen}
                aria-controls="it-mobile-menu"
                aria-label={menuOpen ? t("Close menu", "मेन्यू बंद करें") : t("Open menu", "मेन्यू खोलें")}
                onClick={() => setOpenPath(menuOpen ? null : pathname)}
              >
                {menuOpen ? <FaTimes aria-hidden="true" /> : <FaBars aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>

        <nav id="it-mobile-menu" hidden={!menuOpen} className="it-mobile-menu lg:hidden absolute left-0 right-0 top-full px-3 sm:px-6 py-2" aria-label="Main">
          {NAV_ITEMS.map((item) => (
            <Link key={item.id} to={sectionUrl(item.id)} onClick={(e) => goTo(e, item.id)} className="it-mobile-link">
              {t(item.en, item.hi)}
            </Link>
          ))}
        </nav>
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
      <ItBackToTop label={t("Back to top", "ऊपर जाएँ")} />
    </div>
  );
}

export default ITLayout;

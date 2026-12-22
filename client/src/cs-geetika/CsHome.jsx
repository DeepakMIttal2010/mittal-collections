import { useEffect } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";

import CsContactCards from "./CsContactCards";
import CsMonogram from "./CsMonogram";
import CsSeo from "./CsSeo";
import { BASE_PATH, CONTACT_NOTE, HOME_SEO, HOME_STRIP, ICSI_NOTICE, PROFILE } from "./content";
import { LINKS_PAGE } from "./legalContent";

// Header "About" links to /cs-geetika-mittal#about. The router does not scroll to hashes by itself, and
// this page is lazy, so scroll once it has mounted. Runs on every navigation (click, back/forward,
// direct URL). Reduced-motion visitors get an instant jump. A plain navigation to the homepage (logo
// click) goes to the top; back/forward is left to the browser's own scroll restoration.
function useScrollToAbout() {
  const location = useLocation();
  const navType = useNavigationType();
  useEffect(() => {
    if (location.hash === "#about") {
      const section = document.getElementById("about");
      if (!section) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      section.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      document.getElementById("cs-about-title")?.focus({ preventScroll: true });
    } else if (navType === "PUSH") {
      window.scrollTo(0, 0);
    }
  }, [location.key, location.hash, navType]);
}

function InfoIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.8v.2" />
    </svg>
  );
}

// Homepage = About. Phase 1 design (Design Specification v1.1): header, hero (one CTA, no photo),
// four-cell fact strip, About, Useful Links + Contact cards, ICSI non-affiliation banner.
// Every fact comes from content.js / legalContent.js (owner-verified); nothing is typed here.
function CsHome() {
  useScrollToAbout();
  return (
    <>
      <CsSeo fullTitle={HOME_SEO.title} description={HOME_SEO.description} />

      <section className="cs-hero" aria-labelledby="cs-hero-title">
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20 grid gap-8 md:grid-cols-[1.5fr_1fr] items-center">
          <div className="order-2 md:order-1">
            <p className="cs-eyebrow cs-fade-up text-[var(--cs-gold-text)]">Individual professional profile</p>
            <h1 id="cs-hero-title" className="cs-serif cs-fade-up cs-d1 mt-3 text-[2.25rem] sm:text-5xl lg:text-6xl font-semibold leading-tight text-[var(--cs-navy)]">
              {PROFILE.name}
            </h1>
            <p className="cs-fade-up cs-d1 mt-3 text-lg sm:text-xl font-medium text-[var(--cs-navy-2)]">{PROFILE.designation}</p>
            <span className="cs-rule mt-6" />
            <p className="cs-fade-up cs-d2 mt-6 max-w-xl text-lg text-[var(--cs-ink)] leading-relaxed">{PROFILE.tagline}</p>
            <div className="cs-fade-up cs-d2 mt-8">
              <Link to={`${BASE_PATH}/contact`} className="cs-btn cs-btn-navy w-full sm:w-auto">
                Contact
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </div>
          <div className="order-1 md:order-2 flex justify-center md:justify-end">
            <CsMonogram className="cs-fade-up w-36 sm:w-52 md:w-64" />
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14">
        <div className="grid grid-cols-2 lg:grid-cols-4 overflow-hidden rounded-xl border border-[#e6dfcf] bg-white">
          {HOME_STRIP.map(({ group, items }, i) => (
            <section
              key={group}
              aria-labelledby={`cs-strip-${i}`}
              className={`p-5 sm:p-6 border-[#e6dfcf] ${i === 0 ? "border-b border-r lg:border-b-0" : ""} ${
                i === 1 ? "border-b lg:border-b-0 lg:border-r" : ""
              } ${i === 2 ? "col-span-2" : ""}`}
            >
              <h2 id={`cs-strip-${i}`} className="cs-eyebrow text-[var(--cs-gold-text)]">
                {group}
              </h2>
              <ul className={`mt-3 grid gap-3 ${items.length > 1 ? "grid-cols-2 gap-x-6" : ""}`}>
                {items.map((t) => (
                  <li key={t} className="cs-serif text-lg sm:text-xl font-semibold leading-snug text-[var(--cs-navy)]">
                    {t}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>

      <section id="about" aria-labelledby="cs-about-title" className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 grid gap-8 md:grid-cols-[1fr_1.6fr] scroll-mt-4">
        <div>
          <p className="cs-eyebrow text-[var(--cs-gold-text)]">About</p>
          <h2 id="cs-about-title" tabIndex={-1} className="cs-serif mt-2 text-3xl sm:text-4xl font-semibold text-[var(--cs-navy)]">
            Geetika Mittal
          </h2>
          <span className="cs-rule mt-4" />
        </div>
        <div className="space-y-4 text-lg leading-relaxed text-[var(--cs-ink)]">
          {PROFILE.about.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-10 sm:pb-14 grid gap-6 md:grid-cols-2 items-start">
        <div className="cs-card cs-card-static p-6 sm:p-8">
          <h2 className="cs-serif text-2xl sm:text-3xl font-semibold text-[var(--cs-navy)]">Useful Links</h2>
          <p className="mt-3 text-[var(--cs-ink)] leading-relaxed">{LINKS_PAGE.seo.description}</p>
          <Link to={`${BASE_PATH}/links`} className="cs-textlink mt-6">
            View Useful Links
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
        <div className="cs-card cs-card-static p-6 sm:p-8">
          <h2 className="cs-serif text-2xl sm:text-3xl font-semibold text-[var(--cs-navy)]">Contact</h2>
          <p className="mt-3 mb-5 text-[var(--cs-ink)] leading-relaxed">{CONTACT_NOTE}</p>
          <CsContactCards columns={1} />
          <Link to={`${BASE_PATH}/contact`} className="cs-textlink mt-6">
            Contact page
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-12 sm:pb-16" aria-labelledby="cs-disclaimer-title">
        <div className="flex flex-col gap-4 rounded-xl border border-[#e6dfcf] bg-[var(--cs-ivory-2)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-4">
            <span className="mt-1 shrink-0 text-[var(--cs-navy)]">
              <InfoIcon />
            </span>
            <div>
              <h2 id="cs-disclaimer-title" className="cs-serif text-xl font-semibold text-[var(--cs-navy)]">
                Disclaimer
              </h2>
              <p className="mt-1 leading-relaxed text-[var(--cs-ink)]">{ICSI_NOTICE}</p>
            </div>
          </div>
          <Link to={`${BASE_PATH}/disclaimer`} className="cs-textlink shrink-0">
            Read Disclaimer
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
      </section>
    </>
  );
}

export default CsHome;

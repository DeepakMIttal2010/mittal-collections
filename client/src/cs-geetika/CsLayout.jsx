import { Link, NavLink, Outlet } from "react-router-dom";

import "./cs-theme.css";
import CsVisitTracker from "./CsVisitTracker";
import CsBackToTop from "./CsBackToTop";
import { BASE_PATH, DISCLAIMER, PRACTICE_SERVICES_ENABLED, PROFILE } from "./content";

// Self-contained shell: no shop header, cart, login, banners or WhatsApp.
// Only two top-level links, so they stay inline on mobile (no hamburger needed).
function CsLayout() {
  const { email, phone } = PROFILE;
  return (
    <div className="cs-site min-h-screen flex flex-col">
      <header className="bg-[var(--cs-ivory)] border-b border-[#e6dfcf]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <Link to={BASE_PATH} className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="cs-serif grid place-items-center shrink-0 w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[var(--cs-navy)] text-[var(--cs-gold-soft)] text-xs sm:text-sm font-semibold ring-2 ring-[var(--cs-gold)]/50"
            >
              GM
            </span>
            <span className="min-w-0">
              <span className="cs-serif block text-base sm:text-lg font-semibold text-[var(--cs-navy)] leading-tight">
                {PROFILE.name}
              </span>
              <span className="block text-[11px] sm:text-xs text-[var(--cs-muted)] leading-tight">{PROFILE.designation}</span>
            </span>
          </Link>
          <nav className="flex items-center gap-3 sm:gap-6 shrink-0" aria-label="Main">
            <NavLink to={BASE_PATH} end className="cs-navlink">About</NavLink>
            <NavLink to={`${BASE_PATH}/contact`} className="cs-navlink">Contact</NavLink>
            {PRACTICE_SERVICES_ENABLED && (
              <NavLink to={`${BASE_PATH}/services`} className="cs-navlink">Services</NavLink>
            )}
          </nav>
        </div>
      </header>
      <CsVisitTracker />
      <main id="cs-main" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>
      <footer className="bg-[var(--cs-navy)] text-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 text-sm space-y-3">
          <p className="cs-serif text-base text-white">
            {PROFILE.name}
            <span className="text-[var(--cs-gold-soft)]"> · {PROFILE.designation}</span>
            {PROFILE.membership ? ` · ${PROFILE.membership}` : ""}
          </p>
          {(email || phone) && (
            <p>
              {email && <a className="underline underline-offset-2 hover:text-white" href={`mailto:${email}`}>{email}</a>}
              {email && phone && <span className="mx-2 text-[var(--cs-gold-soft)]">·</span>}
              {phone && (
                <a className="underline underline-offset-2 hover:text-white" href={`tel:+${phone}`}>
                  {PROFILE.phoneDisplay}
                </a>
              )}
            </p>
          )}
          <nav aria-label="Legal and resources" className="flex flex-wrap gap-x-5 gap-y-1">
            <Link className="underline underline-offset-2 hover:text-white" to={`${BASE_PATH}/disclaimer`}>
              Disclaimer
            </Link>
            <Link className="underline underline-offset-2 hover:text-white" to={`${BASE_PATH}/links`}>
              Useful Links
            </Link>
          </nav>
          <p className="text-xs text-slate-300 max-w-3xl">{DISCLAIMER}</p>
        </div>
      </footer>
      <CsBackToTop />
    </div>
  );
}

export default CsLayout;

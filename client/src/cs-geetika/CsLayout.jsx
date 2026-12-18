import { Link, NavLink, Outlet } from "react-router-dom";

import { BASE_PATH, DISCLAIMER, PRACTICE_SERVICES_ENABLED, PROFILE } from "./content";

const linkClass = ({ isActive }) =>
  `px-3 py-2 text-sm font-medium rounded ${
    isActive ? "text-indigo-900 bg-indigo-50" : "text-slate-600 hover:text-indigo-900"
  }`;

// Self-contained shell: no shop header, cart, login, banners or WhatsApp.
function CsLayout() {
  const { email, phone } = PROFILE;
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-800">
      <header className="border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <Link to={BASE_PATH} className="text-lg font-semibold text-indigo-900">
            {PROFILE.name}
            <span className="block text-xs font-normal text-slate-500">{PROFILE.designation}</span>
          </Link>
          <nav className="flex gap-1" aria-label="Main">
            <NavLink to={BASE_PATH} end className={linkClass}>About</NavLink>
            <NavLink to={`${BASE_PATH}/contact`} className={linkClass}>Contact</NavLink>
            {PRACTICE_SERVICES_ENABLED && (
              <NavLink to={`${BASE_PATH}/services`} className={linkClass}>Services</NavLink>
            )}
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="max-w-5xl mx-auto px-4 py-6 text-sm text-slate-600 space-y-2">
          <p className="font-medium text-slate-800">
            {PROFILE.name}, {PROFILE.designation}
            {PROFILE.membership ? ` · ${PROFILE.membership}` : ""}
          </p>
          {(email || phone) && (
            <p>
              {email && <a className="underline" href={`mailto:${email}`}>{email}</a>}
              {email && phone && " · "}
              {phone && <a className="underline" href={`tel:+${phone}`}>{PROFILE.phoneDisplay}</a>}
            </p>
          )}
          <p className="text-xs text-slate-500">{DISCLAIMER}</p>
        </div>
      </footer>
    </div>
  );
}

export default CsLayout;

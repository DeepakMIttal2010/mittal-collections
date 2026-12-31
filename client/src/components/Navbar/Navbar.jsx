import { useState } from "react";
import { NavLink } from "react-router-dom";
import { FaBell, FaBoxes, FaFire, FaGift, FaTag } from "react-icons/fa";
import MegaMenu from "../MegaMenu";
import { useLanguage } from "../../context/LanguageContext";
import { useHasClearance } from "../../hooks/useHasClearance";
import { BULK_NAME, bulkPath } from "../../config/bulkOrders";
import { trackBulkOrderClick } from "../../utils/analytics";

// Mobile no longer gets this row at all — the "Categories" tab in
// BottomNav (MainLayout.jsx) replaces it with a persistent, thumb-reachable
// bottom bar instead of a one-off "☰ Menu" link buried in the navbar.
function Navbar() {
  const { language, t } = useLanguage();
  // MegaMenu's dropdown panels portal to this node (a sibling right after
  // <nav>, outside its own overflow-x-auto scroller) instead of
  // document.body. Portalling straight to body made a keyboard-accessible
  // fix structurally impossible: a browser's natural Tab order follows DOM
  // position, and body-appended content sits after everything else on the
  // page, so even with focus/blur handlers wired up a keyboard user tabbing
  // past a category link would jump to the next header item (or further),
  // never into the open panel's own links. A target positioned immediately
  // after the trigger row keeps Tab order sane. useState (not a plain ref)
  // because the portal target needs to exist and trigger a re-render before
  // MegaMenu's first createPortal call, which a ref's .current wouldn't
  // guarantee in time.
  const [portalRoot, setPortalRoot] = useState(null);
  const hasClearance = useHasClearance();

  // Tighter below 1536px, so the whole English row still fits a 1280-1366px laptop with Bulk Orders in it.
  const linkClass = ({ isActive }) =>
    `text-sm font-medium px-2.5 2xl:px-4 py-3 whitespace-nowrap transition-colors ${
      isActive ? "text-amber-600" : "text-slate-700 hover:text-amber-600"
    }`;

  // Guides has a genuinely separate Hindi URL (/hi/articles/...) rather
  // than a same-URL text swap, since Google needs to be able to index
  // each language as its own page — see ArticleDetail.jsx/Articles.jsx.
  const guidesPath = language === "hi" ? "/hi/articles" : "/articles";
  // Same for New Arrivals (/new-arrivals and /hi/new-arrivals).
  const newArrivalsPath = language === "hi" ? "/hi/new-arrivals" : "/new-arrivals";

  return (
    <>
    <nav className="hidden md:block bg-white border-b border-slate-200">
      {/* overflow-x-auto is safe here — the category dropdown panels
          (MegaMenu.jsx) are portalled straight to <body> precisely so
          this row's own overflow handling can't clip them, unlike an
          earlier version of this fix that set overflow here before the
          panels were portalled. Without this, a row too wide for the
          viewport (long category names, a narrow laptop/browser width)
          would either wrap nav text onto a second line or get silently
          clipped off-screen by the site-wide html/body
          overflow-x:hidden safety net (see mobile-header-overflow-fix)
          — this way it scrolls within itself instead, so every item
          stays reachable. */}
      <div className="max-w-7xl mx-auto px-4 flex items-center overflow-x-auto">
        <div className="flex items-center">
          <NavLink to="/" className={linkClass}>
            {t("Home", "होम")}
          </NavLink>

          {/* Dynamic categories + subcategories mega menu */}
          <MegaMenu linkClassName={linkClass} portalTarget={portalRoot} />

          <NavLink
            to="/trending"
            className={({ isActive }) =>
              `flex items-center gap-1.5 ${linkClass({ isActive })}`
            }
          >
            <FaFire className="text-xs text-amber-500" />
            {t("Top Trending", "टॉप ट्रेंडिंग")}
          </NavLink>

          <NavLink
            to={newArrivalsPath}
            className={({ isActive }) =>
              `flex items-center gap-1.5 ${linkClass({ isActive })}`
            }
          >
            <FaBell className="text-xs text-amber-500" />
            {t("New Arrivals", "नई आवक")}
          </NavLink>

          <NavLink
            to="/gifting"
            className={({ isActive }) =>
              `flex items-center gap-1.5 ${linkClass({ isActive })}`
            }
          >
            <FaGift className="text-xs text-rose-500" />
            {t("Gifting", "गिफ्टिंग")}
          </NavLink>

          <NavLink
            to={bulkPath(language === "hi")}
            onClick={() => trackBulkOrderClick("menu_desktop", language)}
            className={({ isActive }) =>
              `flex items-center gap-1.5 ${linkClass({ isActive })}`
            }
          >
            <FaBoxes className="text-xs text-emerald-600" />
            {t(...BULK_NAME)}
          </NavLink>

          <NavLink to={guidesPath} className={linkClass}>
            {t("Guides", "गाइड")}
          </NavLink>

          {/* Shown only once a verified-MRP item qualifies (the route
              itself stays and has its own empty state). Last in the row
              on purpose: it appears after a fetch, and appearing at the
              end shifts no other link (the nav row is CLS-sensitive,
              see scripts/fetch-nav-categories.mjs). */}
          {hasClearance && (
            <NavLink
              to="/clearance-sale"
              className={({ isActive }) =>
                `flex items-center gap-1.5 ${linkClass({ isActive })}`
              }
            >
              <FaTag className="text-xs text-red-600" />
              {t("Clearance Sale", "क्लियरेंस सेल")}
            </NavLink>
          )}
        </div>
      </div>
    </nav>
    <div ref={setPortalRoot} />
    </>
  );
}

export default Navbar;

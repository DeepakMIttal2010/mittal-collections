import { useLocation } from "react-router-dom";

import AppRoutes from "./routes/AppRoutes";
import ScrollToTop from "./components/ScrollToTop";
import BackToTopButton from "./components/BackToTopButton";
import ZoomControl from "./components/ZoomControl";
import VisitTracker from "./components/VisitTracker";
import WhatsAppButton from "./components/WhatsAppButton";
import CompareBar from "./components/CompareBar";
import ErrorBoundary from "./components/ErrorBoundary";
import { CS_GEETIKA_BASE_PATH } from "./cs-geetika";
import { isGamePath } from "./utils/languageFromPath";
import { IT_PRIVACY_POLICY_PATH } from "./config/itPaths";
import { AC_PRIVACY_PATH } from "./config/acPaths";

// These auth pages are short, vertically-centered forms whose own
// primary CTA (Sign in / Create account / etc.) lands inside the exact
// viewport band BackToTopButton/WhatsAppButton float in on common
// mobile heights -- confirmed live (mobile audit, 2026-09-27) covering
// the button text itself, not just nearby whitespace. Unlike a long
// scrollable page (Cart, Category), there's no "end of content" to add
// trailing space to here -- the collision is with the FIRST view. A
// customer mid-login doesn't need a floating WhatsApp chat prompt
// competing with Sign In anyway, so the simplest correct fix is not
// rendering either button on these routes rather than chasing exact
// spacing across every viewport height a banner could still be showing.
const AUTH_PAGE_PREFIXES = ["/login", "/register", "/forgot-password", "/reset-password"];

function App() {
  const { pathname } = useLocation();
  const isAdmin = pathname.startsWith("/admin");
  // CS Geetika Mittal is a separate profile site: no shop widgets/tracking on it.
  const isCsSite = pathname.startsWith(CS_GEETIKA_BASE_PATH);
  const isAuthPage = AUTH_PAGE_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  // The Snake page has on-screen controls at the bottom of the screen, exactly where these floating
  // buttons sit, so none of them is shown there.
  const isGamePage = isGamePath(pathname);

  // IT Services has its own WhatsApp line (config/itServices.js); the shop
  // chat button must not send those leads to the shop number.
  const isItServicesPage = /^\/(hi\/)?it-services\/?$/.test(pathname);
  // The IT privacy policy uses the IT layout too, so the shop's floating widgets are hidden there, and
  // it is also kept out of the shop visit log, which stores region, city and account (see VisitTracker below).
  const isItPolicyPage = pathname.replace(/\/$/, "") === IT_PRIVACY_POLICY_PATH;
  // Accounting Services has the same standalone layout and reuses that business WhatsApp line, so the shop
  // floating widgets are hidden there too.
  const isAccountingServicesPage = /^\/(hi\/)?accounting-services\/?$/.test(pathname);
  // Its privacy page too. Visit tracking is not changed for it.
  const isAcPrivacyPage = pathname.replace(/\/$/, "") === AC_PRIVACY_PATH;

  return (
    <>
      <ScrollToTop />
      <ErrorBoundary resetKey={pathname}>
        <AppRoutes />
      </ErrorBoundary>
      {!isAuthPage && !isGamePage && !isCsSite && !isItServicesPage && !isItPolicyPage && !isAccountingServicesPage && !isAcPrivacyPage && <BackToTopButton />}
      {isAdmin && <ZoomControl />}
      {/* IT Services and Accounting Services each have their own visit log (/api/it-visits, /api/ac-visits); keep both out of the shop PageVisit, like the CS site. */}
      {!isItServicesPage && !isItPolicyPage && !isAccountingServicesPage && !isCsSite && <VisitTracker />}
      {!isAdmin && !isAuthPage && !isGamePage && !isCsSite && !isItServicesPage && !isItPolicyPage && !isAccountingServicesPage && !isAcPrivacyPage && <WhatsAppButton />}
      {!isAdmin && !isGamePage && !isCsSite && !isItServicesPage && !isItPolicyPage && !isAccountingServicesPage && !isAcPrivacyPage && <CompareBar />}
    </>
  );
}

export default App;

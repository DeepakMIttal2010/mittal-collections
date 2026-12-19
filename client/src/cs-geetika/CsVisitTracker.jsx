import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import API_BASE_URL from "../services/api";
import { isInternalDevice } from "../utils/visitorId";
import { CS_KNOWN_PATHS } from "./content";

// Page-view beacon for the CS Geetika Mittal site, written to its own server
// collection (not the shop's PageVisit). Own anonymous visitor id; no IP or
// city is sent or stored. Shop coupling to remove when this site is separated:
// API_BASE_URL and isInternalDevice (owner/staff browsers are never counted).
const VISITOR_KEY = "cs_visitor_id";
const SESSION_KEY = "cs_session_started";

const getVisitorId = () => {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return null; // storage blocked: skip counting rather than invent ids
  }
};

// First page view of this browser tab/session = a "visit"; only that one
// carries the referrer (later in-site navigations would just repeat the site).
const isSessionEntry = () => {
  try {
    if (sessionStorage.getItem(SESSION_KEY)) return false;
    sessionStorage.setItem(SESSION_KEY, "1");
    return true;
  } catch {
    return false;
  }
};

// Only real pages are counted; a mistyped URL (CS not-found page) is not a visit.
const isKnownPage = (pathname) =>
  CS_KNOWN_PATHS.includes(pathname.replace(/\/+$/, "").toLowerCase());

function CsVisitTracker() {
  const { pathname } = useLocation();

  useEffect(() => {
    // navigator.webdriver = Playwright/Selenium even with a spoofed user agent.
    if (navigator.webdriver || isInternalDevice() || !isKnownPage(pathname)) return;
    const visitorId = getVisitorId();
    if (!visitorId) return;
    const entry = isSessionEntry();

    fetch(`${API_BASE_URL}/cs-visits/visit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname, visitorId, entry, referrer: entry ? document.referrer : "" }),
      keepalive: true,
    }).catch(() => {
      // best-effort: tracking must never break the page
    });
  }, [pathname]);

  return null;
}

export default CsVisitTracker;

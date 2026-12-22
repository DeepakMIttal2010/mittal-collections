import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import API_BASE_URL from "../services/api";
import { isInternalDevice } from "../utils/visitorId";
import { getBrowserVisitorId } from "./acVisitorId";

// Page-view beacon for the Accounting Services pages, written to its own server
// collection (not the shop's PageVisit, not the CS log). Own anonymous visitor
// id (acVisitorId.js; replaced after 365 days). No IP, city, user id, email or
// phone is sent or stored. Shop coupling: API_BASE_URL and isInternalDevice
// (owner/staff browsers are never counted).
const SESSION_KEY = "ac_session_started";
// Only the two real pages; anything else under this layout is never counted.
const AC_PATH_RE = /^\/(?:hi\/)?accounting-services\/?$/;

// First page view of this browser tab/session = a "visit"; only that one
// carries the referrer and the campaign tags (later in-site navigations would
// just repeat the site).
const isSessionEntry = () => {
  try {
    if (sessionStorage.getItem(SESSION_KEY)) return false;
    sessionStorage.setItem(SESSION_KEY, "1");
    return true;
  } catch {
    return false;
  }
};

// Exactly three campaign tags from the link that was clicked, nothing else from
// the query string. The server validates them again (lowercase a-z 0-9 _ -, 40 chars).
const readCampaignTags = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    return {
      utmSource: params.get("utm_source") || "",
      utmMedium: params.get("utm_medium") || "",
      utmCampaign: params.get("utm_campaign") || "",
    };
  } catch {
    return { utmSource: "", utmMedium: "", utmCampaign: "" };
  }
};

function AcVisitTracker() {
  const { pathname } = useLocation();

  useEffect(() => {
    // Everything that touches browser storage is inside one try/catch: reading
    // window.localStorage itself can throw (SecurityError), and so can the shop's
    // isInternalDevice(). Tracking is skipped silently; the page must never break.
    try {
      // navigator.webdriver = Playwright/Selenium even with a spoofed user agent.
      if (navigator.webdriver || isInternalDevice() || !AC_PATH_RE.test(pathname)) return;
      const visitorId = getBrowserVisitorId();
      if (!visitorId) return;
      const entry = isSessionEntry();
      const tags = entry ? readCampaignTags() : {};

      fetch(`${API_BASE_URL}/ac-visits/visit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: pathname, visitorId, entry, referrer: entry ? document.referrer : "", ...tags }),
        keepalive: true,
      }).catch(() => {
        // best-effort: tracking must never break the page
      });
    } catch {
      // storage/browser API unavailable: skip tracking
    }
  }, [pathname]);

  return null;
}

export default AcVisitTracker;

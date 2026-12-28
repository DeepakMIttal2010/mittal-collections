import { lazy } from "react";
import { Route } from "react-router-dom";

import { IT_PRIVACY_POLICY_PATH } from "../config/itPaths";

// Single integration point with the shop app (same pattern as cs-geetika):
// mounted in routes/AppRoutes.jsx OUTSIDE the shop MainLayout, so none of the
// shop header, promo bars or footer render on these pages. The layout chunk
// also starts the page chunk in parallel so the two do not load one after the other.
const loadPage = () =>
  window.location.pathname === IT_PRIVACY_POLICY_PATH ? import("./ItPrivacyPolicy") : import("../pages/ITServices");
const ITLayout = lazy(() => Promise.all([import("./ITLayout"), loadPage()]).then(([layout]) => layout));
const ITServices = lazy(() => import("../pages/ITServices"));
const ItPrivacyPolicy = lazy(() => import("./ItPrivacyPolicy"));

export const itServicesRoutes = (
  <Route element={<ITLayout />}>
    <Route path="/it-services" element={<ITServices />} />
    <Route path="/hi/it-services" element={<ITServices />} />
    {/* Static path: wins over the shop's generic /policies/:slug route for this one policy only. */}
    <Route path={IT_PRIVACY_POLICY_PATH} element={<ItPrivacyPolicy />} />
  </Route>
);

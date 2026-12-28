import { lazy } from "react";
import { Route } from "react-router-dom";

import { AC_PRIVACY_PATH } from "../config/acPaths";

// Single integration point with the shop app (same pattern as it-services and cs-geetika):
// mounted in routes/AppRoutes.jsx OUTSIDE the shop MainLayout, so none of the shop header,
// promo bars or footer render on these pages. The layout chunk also starts the page chunk in
// parallel so the two do not load one after the other.
const loadPage = () =>
  window.location.pathname === AC_PRIVACY_PATH ? import("./AcPrivacyPolicy") : import("../pages/AccountingServices");
const AccountingLayout = lazy(() => Promise.all([import("./AccountingLayout"), loadPage()]).then(([layout]) => layout));
const AccountingServices = lazy(() => import("../pages/AccountingServices"));
const AcPrivacyPolicy = lazy(() => import("./AcPrivacyPolicy"));

export const accountingServicesRoutes = (
  <Route element={<AccountingLayout />}>
    <Route path="/accounting-services" element={<AccountingServices />} />
    <Route path="/hi/accounting-services" element={<AccountingServices />} />
    <Route path={AC_PRIVACY_PATH} element={<AcPrivacyPolicy />} />
  </Route>
);

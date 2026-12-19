import { lazy } from "react";
import { Route } from "react-router-dom";

// Single integration point with the shop app (same pattern as it-services and cs-geetika):
// mounted in routes/AppRoutes.jsx OUTSIDE the shop MainLayout, so none of the shop header,
// promo bars or footer render on these pages. The layout chunk also starts the page chunk in
// parallel so the two do not load one after the other.
const AccountingLayout = lazy(() =>
  Promise.all([import("./AccountingLayout"), import("../pages/AccountingServices")]).then(([layout]) => layout),
);
const AccountingServices = lazy(() => import("../pages/AccountingServices"));

export const accountingServicesRoutes = (
  <Route element={<AccountingLayout />}>
    <Route path="/accounting-services" element={<AccountingServices />} />
    <Route path="/hi/accounting-services" element={<AccountingServices />} />
  </Route>
);

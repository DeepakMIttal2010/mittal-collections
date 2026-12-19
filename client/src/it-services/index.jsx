import { lazy } from "react";
import { Route } from "react-router-dom";

// Single integration point with the shop app (same pattern as cs-geetika):
// mounted in routes/AppRoutes.jsx OUTSIDE the shop MainLayout, so none of the
// shop header, promo bars or footer render on these pages. The layout chunk
// also starts the page chunk in parallel so the two do not load one after the other.
const ITLayout = lazy(() =>
  Promise.all([import("./ITLayout"), import("../pages/ITServices")]).then(([layout]) => layout),
);
const ITServices = lazy(() => import("../pages/ITServices"));

export const itServicesRoutes = (
  <Route element={<ITLayout />}>
    <Route path="/it-services" element={<ITServices />} />
    <Route path="/hi/it-services" element={<ITServices />} />
  </Route>
);

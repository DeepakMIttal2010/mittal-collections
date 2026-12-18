import { lazy } from "react";
import { Navigate, Route } from "react-router-dom";

import { BASE_PATH, PRACTICE_SERVICES_ENABLED } from "./content";

// Single integration point with the shop app. To separate this site, mount
// these routes in the new app's router and delete the line in AppRoutes.jsx.
const CsLayout = lazy(() => import("./CsLayout"));
const CsAbout = lazy(() => import("./CsAbout"));
const CsServices = lazy(() => import("./CsServices"));
const CsContact = lazy(() => import("./CsContact"));

export const csGeetikaRoutes = (
  <Route path={BASE_PATH} element={<CsLayout />}>
    <Route index element={<CsAbout />} />
    <Route path="contact" element={<CsContact />} />
    {/* Restricted practice services stay off until COP/ICSI eligibility is
        established: the URL redirects to About while the flag is false. */}
    <Route
      path="services"
      element={PRACTICE_SERVICES_ENABLED ? <CsServices /> : <Navigate to={BASE_PATH} replace />}
    />
  </Route>
);

export { BASE_PATH as CS_GEETIKA_BASE_PATH };

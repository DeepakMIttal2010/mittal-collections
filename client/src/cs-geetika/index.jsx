import { lazy } from "react";
import { Navigate, Route } from "react-router-dom";

import { BASE_PATH, PRACTICE_SERVICES_ENABLED } from "./content";

// Single integration point with the shop app. To separate this site, mount
// these routes in the new app's router and delete the line in AppRoutes.jsx.
const CsLayout = lazy(() => import("./CsLayout"));
const CsHome = lazy(() => import("./CsHome"));
const CsServices = lazy(() => import("./CsServices"));
const CsContact = lazy(() => import("./CsContact"));
const CsDisclaimer = lazy(() => import("./CsDisclaimer"));
const CsLinks = lazy(() => import("./CsLinks"));
const CsNotFound = lazy(() => import("./CsNotFound"));

export const csGeetikaRoutes = (
  <Route path={BASE_PATH} element={<CsLayout />}>
    <Route index element={<CsHome />} />
    <Route path="contact" element={<CsContact />} />
    <Route path="disclaimer" element={<CsDisclaimer />} />
    <Route path="links" element={<CsLinks />} />
    {/* Restricted practice services stay off until COP/ICSI eligibility is
        established: the URL redirects to About while the flag is false. */}
    <Route
      path="services"
      element={PRACTICE_SERVICES_ENABLED ? <CsServices /> : <Navigate to={BASE_PATH} replace />}
    />
    {/* Any other URL under the CS prefix: CS-branded page (never the shop's). The HTTP 404 status
        itself is sent by client/middleware.js (browsers) and client/api/render.js (bots). */}
    <Route path="*" element={<CsNotFound />} />
  </Route>
);

export { BASE_PATH as CS_GEETIKA_BASE_PATH };

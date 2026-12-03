// SC-3b: the ONE definition of the Reports page's conversion-funnel steps,
// used by the funnel numbers (adminController.getReportsData) and by their
// drill-down lists (trafficDetailsController), so a step and its list can
// never disagree. Each step counts distinct visitors who reached a page of
// that kind in the range.
//
// FN-01 (owner D7): "Viewed a Product" includes Hindi product pages
// (/hi/product/...) as well as English ones. Cart and checkout have no
// Hindi routes.

export const FUNNEL_STEPS = {
  visitors: null, // every page
  product: /^\/(hi\/)?product\//,
  cart: "/cart",
  checkout: "/checkout",
};

// The PageVisit match for a step (without the date range).
export const funnelStepMatch = (step) => {
  const path = FUNNEL_STEPS[step];
  return path === null || path === undefined ? {} : { path };
};

export const isFunnelStep = (step) => Object.prototype.hasOwnProperty.call(FUNNEL_STEPS, step);

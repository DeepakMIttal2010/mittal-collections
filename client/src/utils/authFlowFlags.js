// Two per-tab flags for the signup flow (checkout login PR-1, 2026-12-14). sessionStorage, so they
// survive a reload of the same tab but never leak into another tab or a later visit.
//
// - mobile step pending: set when a brand-new Google account is asked for its mobile number,
//   cleared once the number is saved. Only this flag (never "the user has no mobile") makes the
//   login page re-open the mobile step after a reload, so older customers without a mobile are
//   never pushed into it.
// - welcome pending: set when an account is created. The welcome popup waits while the customer
//   is on /checkout and shows once on the next page; showing it clears the flag.

const MOBILE_STEP_KEY = "mc_mobile_step_pending";
const WELCOME_KEY = "mc_welcome_pending";

const read = (key) => {
  try {
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};

const write = (key, on) => {
  try {
    if (on) sessionStorage.setItem(key, "1");
    else sessionStorage.removeItem(key);
  } catch {
    // Storage blocked (private mode etc.): the flow still works within this page view.
  }
};

export const isMobileStepPending = () => read(MOBILE_STEP_KEY);
export const setMobileStepPending = (on) => write(MOBILE_STEP_KEY, on);

export const isWelcomePending = () => read(WELCOME_KEY);
export const setWelcomePending = (on) => write(WELCOME_KEY, on);

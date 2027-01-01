// Version of the consent and privacy wording shown to customers, stored with
// every review. The form sends back the version it showed; an old one is
// refused.
//
// The texts, with their own copy of the version, are in
// client/src/config/customerFeedback.js: change both together. A version that
// is not final, such as "2027-02-draft", closes the form.
export const CONSENT_VERSION = "2027-01-v1";

// Second lock: true only while the privacy notice in that file has no
// "[to be confirmed]" gaps (a test checks this). Opened by the owner's decision
// of 2027-01-01, for a link sent to a few customers. No legal adviser has
// reviewed the wording yet.
export const NOTICE_COMPLETE = true;

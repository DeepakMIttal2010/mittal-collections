// Version of the consent and privacy wording shown to customers, stored with
// every review. The form sends back the version it showed; an old one is
// refused.
//
// The texts, with their own copy of the version, are in
// client/src/config/customerFeedback.js: change both together. Still a draft,
// which keeps the form closed: the owner and a legal adviser have not
// approved the wording yet.
export const CONSENT_VERSION = "2026-12-draft";

// Second lock: stays false until the privacy notice in that file has no
// "[to be confirmed]" gaps AND has passed the legal review. A test makes sure
// it is never true while the notice has a gap.
export const NOTICE_COMPLETE = false;

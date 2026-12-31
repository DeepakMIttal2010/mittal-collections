// A1 Mail Log: the kinds of email the site sends (meta.type on every
// sendEmail call). One list, shared by the MailLog model (allowed values)
// and the test-guard that checks every production call names its type.
export const MAIL_TYPES = [
  // Account
  "otp",
  "welcome",
  "password_reset",
  "password_changed",
  "account_status",
  "admin_otp_alert",
  // Orders
  "order_status",
  "order_confirmation",
  "payment_reminder",
  "admin_payment_review",
  // Returns, tickets, questions
  "return_status",
  "admin_return_new",
  "ticket_reply",
  "ticket_status",
  "admin_ticket_new",
  "question_answer",
  "admin_question_new",
  "admin_business_enquiry",
  "admin_it_enquiry",
  "it_enquiry_confirmation",
  "admin_ac_enquiry",
  "ac_enquiry_confirmation",
  // Reminders and marketing
  "cart_reminder",
  "back_in_stock",
  "price_drop",
  "loyalty_expiry",
  "review_request",
  "admin_review_copy",
  "newsletter",
  // Admin-composed (Mailbox, stage B) and anything untagged
  "admin_compose",
  "other",
];

// A1b: why an email was deliberately NOT sent (status "skipped" on a MailLog
// record). NO_EMAIL: the customer has no address. OPTED_OUT: they turned
// reminder emails off. NO_ELIGIBLE_ITEM: nothing left to ask about (returned
// or already reviewed). CLAIM_UNCONFIRMED: an earlier attempt was claimed but
// never confirmed, so it is unknown whether it went out and it is not re-sent.
// CONCURRENT_CLAIM: another run took the send first. RECENT_CONFIRMATION: this
// address already got an enquiry confirmation in the last 24 hours. HOURLY_LIMIT:
// the IT and Accounting forms together reached their confirmations, or their alerts
// to the business, for this hour.
// LOG_UNAVAILABLE: the Email Log could not be read, so the limits were unknown.
export const MAIL_SKIP_REASONS = ["NO_EMAIL", "OPTED_OUT", "NO_ELIGIBLE_ITEM", "CLAIM_UNCONFIRMED", "CONCURRENT_CLAIM", "RECENT_CONFIRMATION", "HOURLY_LIMIT", "LOG_UNAVAILABLE"];

// The three emails of the review cron (all have type "review_request").
export const MAIL_NOTICES = ["feedback", "request", "reminder"];

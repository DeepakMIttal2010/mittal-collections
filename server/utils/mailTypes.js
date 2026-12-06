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

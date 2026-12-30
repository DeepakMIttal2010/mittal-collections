// A2 Communication History: plain words for what the server stores.
// "Sent / Accepted" means the email service took the email; it does not say
// the customer's inbox received it (that needs the later webhook stage).

export const STATUS_LABELS = { accepted: "Sent / Accepted", failed: "Failed", skipped: "Skipped" };

export const STATUS_STYLES = {
  accepted: "bg-emerald-50 text-emerald-700",
  failed: "bg-red-50 text-red-700",
  skipped: "bg-amber-50 text-amber-700",
};

// Why an email was deliberately not sent (the codes the server stores).
export const SKIP_REASON_TEXT = {
  NO_EMAIL: "No email address on file",
  OPTED_OUT: "Customer turned off reminder emails",
  NO_ELIGIBLE_ITEM: "Nothing left to review (returned or already reviewed)",
  CLAIM_UNCONFIRMED: "An earlier attempt was not confirmed, so it was not sent again",
  CONCURRENT_CLAIM: "Another run was already sending it",
  RECENT_CONFIRMATION: "Already sent a confirmation in the last 24 hours",
  HOURLY_LIMIT: "Hourly limit for enquiry confirmations reached",
  LOG_UNAVAILABLE: "The email log could not be checked, so it was not sent",
};

// Shorter names for the filter list.
export const SKIP_REASON_FILTER_LABELS = {
  NO_EMAIL: "No address",
  OPTED_OUT: "Opted out of reminders",
  NO_ELIGIBLE_ITEM: "No item to review",
  CLAIM_UNCONFIRMED: "Earlier attempt unconfirmed",
  CONCURRENT_CLAIM: "Another run sending",
  RECENT_CONFIRMATION: "Confirmation sent recently",
  HOURLY_LIMIT: "Hourly limit reached",
  LOG_UNAVAILABLE: "Email log not readable",
};

export const MAIL_TYPE_LABELS = {
  otp: "Sign-in code",
  welcome: "Welcome",
  password_reset: "Password reset",
  password_changed: "Password changed",
  account_status: "Account status",
  admin_otp_alert: "Admin sign-in alert",
  order_status: "Order status",
  order_confirmation: "Order confirmation",
  payment_reminder: "Payment reminder",
  admin_payment_review: "Payment review (admin)",
  return_status: "Return status",
  admin_return_new: "New return (admin)",
  ticket_reply: "Support reply",
  ticket_status: "Support ticket status",
  admin_ticket_new: "New ticket (admin)",
  question_answer: "Question answered",
  admin_question_new: "New question (admin)",
  it_enquiry_confirmation: "IT enquiry confirmation",
  ac_enquiry_confirmation: "Accounting enquiry confirmation",
  cart_reminder: "Cart reminder",
  back_in_stock: "Back in stock",
  price_drop: "Price drop",
  loyalty_expiry: "Loyalty points expiry",
  review_request: "Review request",
  admin_review_copy: "Review request (owner's copy)",
  newsletter: "Newsletter",
  admin_compose: "Written by admin",
  other: "Other",
};

export const NOTICE_LABELS = {
  feedback: "Delivery feedback request",
  request: "Review request",
  reminder: "Review reminder",
};

export const mailTypeLabel = (row) =>
  (row.type === "review_request" && NOTICE_LABELS[row.notice]) || MAIL_TYPE_LABELS[row.type] || row.type;

export const reasonText = (row) => {
  if (row.status === "skipped") return SKIP_REASON_TEXT[row.reasonCode] || row.reasonCode || "";
  if (row.status === "failed") return row.failureReason || "";
  return "";
};

export const NOTIFICATION_TYPE_LABELS = {
  order_status: "Order status",
  ticket_reply: "Support reply",
  return_status: "Return status",
  back_in_stock: "Back in stock",
  loyalty_points: "Loyalty points",
  price_drop: "Price drop",
  account_status: "Account status",
  question_answered: "Question answered",
};

// Admin screens write times in India time.
export const formatIst = (value) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })
    : "";

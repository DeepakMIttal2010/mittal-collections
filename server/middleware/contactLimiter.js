import rateLimit from "express-rate-limit";

// Hourly cap for the PUBLIC contact endpoint (POST /api/contact), in addition to the existing
// per-minute emailTriggerLimiter (15/min per IP).
//
// The per-minute limit alone still allows ~900 messages an hour from one address. 30 per hour per IP
// is one every two minutes: far above what a genuine visitor submits (a few forms an hour at most,
// even on a shared office or mobile-carrier address), and 30x lower than the per-minute ceiling for
// a spammer. Admin routes of the same router are NOT covered (see routes/contactRoutes.js).
//
// Like the other limiters, the counter is in memory: it resets when the server restarts and is
// per-instance. It slows spam down; it is not a CAPTCHA.
export const CONTACT_HOURLY_LIMIT = 30;

export const createContactHourlyLimiter = ({ limit = CONTACT_HOURLY_LIMIT, windowMs = 60 * 60 * 1000 } = {}) =>
  rateLimit({
    windowMs,
    // DISABLE_AUTH_RATE_LIMIT is the CI/e2e switch used by every limiter in this app. Never set in production.
    limit: process.env.DISABLE_AUTH_RATE_LIMIT === "true" ? 10000 : limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many messages from this network. Please try again later or contact us on WhatsApp.",
    },
  });

export const contactHourlyLimiter = createContactHourlyLimiter();

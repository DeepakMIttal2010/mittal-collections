import rateLimit from "express-rate-limit";

// Public enquiry form. 10/hour per client IP: loose enough for an office or
// mobile-carrier network where several genuine owners share one address
// (honeypot + minimum-fill-time catch real spam); this only stops floods.
// req.ip relies on app.js's `trust proxy` setting (2 hops) — not changed here.
export const businessEnquiryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: process.env.DISABLE_AUTH_RATE_LIMIT === "true" ? 10000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many enquiries from this network. Please try again later or contact us on WhatsApp.",
  },
});

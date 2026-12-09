import { normalizeWhatsappPhone } from "./whatsappPhone.js";

// WhatsApp outreach (owner-approved design v2, 2026-12-09): the Full Admin's
// abandoned-cart and customer lists carry the customer's WhatsApp-ready number
// and language so the admin can open a chat by hand. Nothing is sent by the
// server. null when there is no customer or no usable mobile; the number is
// never returned in any other shape.
export const whatsappContactFor = (user) => {
  if (!user) return null;
  const phone = normalizeWhatsappPhone(user.mobile);
  if (!phone) return null;
  return { phone, language: user.preferredLanguage === "hi" ? "hi" : "en" };
};

// Full Admin = an admin with no restricted staff role (same rule as
// middleware/requireFullAdmin.js). Restricted staff never get the number.
export const isFullAdminRequest = (req) => Boolean(req.user) && req.user.role === "admin" && !req.user.adminRole;

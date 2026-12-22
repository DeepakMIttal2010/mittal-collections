// The one business WhatsApp line shared by the Mittal Collections service sections (IT Services and
// Accounting Services). This file holds CONTACT DETAILS ONLY: the number and the wa.me link builder.
// Each section keeps its own message text, content, enquiry subject and privacy wording in its own
// config, and neither section imports the other.
//
// This is a SEPARATE line from the shop's: the shop number lives in the admin site settings
// (settingsService) and drives WhatsAppButton.jsx. Nothing here reads or writes it, and nothing in the
// shop reads this file. Change the services number in this one place only.
//
// Dependency-free on purpose: client/api/render.js (a separate serverless function) imports the section
// configs, and through them this file.
export const BUSINESS_WHATSAPP_NUMBER = "919711208074"; // +91 9711208074

export const buildBusinessWhatsAppUrl = (message) =>
  `https://wa.me/${BUSINESS_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;

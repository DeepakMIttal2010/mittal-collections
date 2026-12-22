// All copy and contact details for the CS Geetika Mittal site live here, so the
// module can be lifted out into its own app/domain by copying this folder.
//
// COMPLIANCE (owner decision): Geetika Mittal is an Associate Member of ICSI
// (ACS) and does NOT currently hold a Certificate of Practice (COP). Until COP
// and applicable ICSI formalities are complete this site is an individual
// professional profile only. Do NOT use "Company Secretary in Practice",
// "Practising CS" or "CS firm/proprietor" wording, and keep
// PRACTICE_SERVICES_ENABLED false. Verify wording against ICSI rules.
//
// Fields marked TODO are intentionally empty: never invent a membership number
// or contact details. Empty values are hidden by the pages.
export const BASE_PATH = "/cs-geetika-mittal";
// Pages that exist. Anything else under BASE_PATH is "not found" (real HTTP 404 from
// client/middleware.js and client/api/render.js). Those two files keep hand-copies of this
// list; scripts/cs-shell-middleware.test.mjs fails if the copies drift. "/services" is not
// listed on purpose: it redirects while PRACTICE_SERVICES_ENABLED is false.
export const CS_KNOWN_PATHS = [BASE_PATH, `${BASE_PATH}/contact`, `${BASE_PATH}/disclaimer`, `${BASE_PATH}/links`];
// Change to the new domain when this site is separated.
export const SITE_ORIGIN = "https://www.mittalcollections.com";

// 1200x630 PNG in /public, used for link previews (WhatsApp/Facebook/LinkedIn).
export const OG_IMAGE_PATH = "/cs-geetika/og.png";

// Professional photograph for the hero frame. Empty = "GM" monogram is shown.
// TODO: add the real photo (e.g. "/cs-geetika/geetika.jpg" in /public) once
// supplied. Never use stock or AI-generated faces.
export const PHOTO_SRC = "";

// Flip to true ONLY after COP is obtained and ICSI permissions are clear.
// Shows the Services page + nav link and allows practice-service copy.
export const PRACTICE_SERVICES_ENABLED = false;

export const PROFILE = {
  name: "CS Geetika Mittal",
  designation: "Associate Member, ICSI (ACS)",
  tagline: "Company law and corporate compliance professional.",
  membership: "", // TODO: ACS membership number, exactly as on the ICSI record
  email: "geetikacs.jindal@gmail.com",
  phone: "919971678662", // digits with country code: used for tel: and wa.me links
  phoneDisplay: "+91 99716 78662",
  city: "Ghaziabad, Uttar Pradesh, India", // city only: never publish a residential address
  about: [
    "Geetika Mittal is an Associate Member of the Institute of Company Secretaries of India (ICSI), with a professional focus on company law and corporate compliance.",
    "This website is her individual professional profile.",
  ],
  // Owner-confirmed. Add experience/topics only when verified; never invent.
  // Membership is shown from `designation` (HOME_STRIP below), not as a separate "Company Secretary"
  // qualification: that wording alone can read as a practising status.
  qualifications: [{ title: "Bachelor of Commerce (B.Com)", detail: "" }],
  // Only what the existing verified copy already says (focus on company law and
  // corporate compliance). Not a list of services.
  interests: ["Company law", "Corporate compliance"],
  highlights: [],
};

// Homepage fact strip: three headed groups, four cells. Hand-mirrored in client/api/render.js (bot
// body, same headings/items/order); scripts/cs-home-phase1.test.mjs checks text and order.
export const HOME_STRIP = [
  { group: "Qualifications", items: PROFILE.qualifications.map((q) => q.title) },
  { group: "Professional membership", items: [PROFILE.designation] },
  { group: "Areas of focus", items: PROFILE.interests },
];

// Homepage banner. Exact approved sentence from the Disclaimer page (legalContent.js, bullet 3);
// a test fails if the two ever differ. Mirrored in client/api/render.js.
export const ICSI_NOTICE =
  "It is not an official website of ICSI and is not affiliated with, approved by or endorsed by ICSI.";

// Homepage (About) SEO. Hand-mirrored in client/api/render.js (CS_GEETIKA_COPY) for
// bots that do not run JavaScript; scripts/render-cs-geetika.test.mjs fails if
// the two copies drift apart.
export const HOME_SEO = {
  title: `${PROFILE.name} | ${PROFILE.designation}`,
  description: `${PROFILE.name}, ${PROFILE.designation}. Individual professional profile focused on company law and corporate compliance.`,
};

// Contact page. Hand-mirrored in client/api/render.js (CS_GEETIKA_COPY.contact).
export const CONTACT_SEO = {
  title: `Contact | ${PROFILE.name}, ${PROFILE.designation}`,
  description: `Contact ${PROFILE.name}, ${PROFILE.designation}, ${PROFILE.city}, by email, phone or WhatsApp.`,
};
export const CONTACT_NOTE =
  "For general contact only. This website does not offer professional practice services.";

// Used only when PRACTICE_SERVICES_ENABLED is true.
export const SERVICES = [
  { title: "Company incorporation", text: "Private limited company, One Person Company and LLP registration, including name approval, MOA/AOA and post-incorporation formalities." },
  { title: "ROC annual compliance", text: "Annual returns, financial statement filings, director KYC and other recurring Registrar of Companies filings." },
  { title: "Board and general meetings", text: "Notices, agendas, minutes and registers for board meetings and shareholder meetings." },
  { title: "Changes in company structure", text: "Change of directors, registered office, authorised capital, share transfers and allotments." },
  { title: "LLP compliance", text: "Annual filings, partner changes and agreement amendments for LLPs." },
  { title: "Advisory and due diligence", text: "Guidance on company law questions and secretarial due diligence for funding or restructuring." },
];

export const DISCLAIMER =
  "This website is an individual professional profile. It is general information, not professional or legal advice, and does not offer or solicit professional practice services.";

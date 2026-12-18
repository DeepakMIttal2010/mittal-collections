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
// Change to the new domain when this site is separated.
export const SITE_ORIGIN = "https://www.mittalcollections.com";

// 1200x630 PNG in /public, used for link previews (WhatsApp/Facebook/LinkedIn).
export const OG_IMAGE_PATH = "/cs-geetika/og.png";

// Flip to true ONLY after COP is obtained and ICSI permissions are clear.
// Shows the Services page + nav link and allows practice-service copy.
export const PRACTICE_SERVICES_ENABLED = false;

export const PROFILE = {
  name: "CS Geetika Mittal",
  designation: "Associate Member, ICSI (ACS)",
  tagline: "Company law and corporate compliance professional.",
  membership: "", // TODO: ACS membership number, exactly as on the ICSI record
  email: "", // TODO
  phone: "", // TODO (digits only with country code, e.g. 919999999999)
  city: "", // TODO
  about: [
    "Geetika Mittal is an Associate Member of the Institute of Company Secretaries of India (ICSI), with a professional focus on company law and corporate compliance.",
    "This website is her individual professional profile.",
  ],
  // TODO: add real, verifiable items only (qualifications, experience, topics).
  highlights: [],
};

// About page SEO. Hand-mirrored in client/api/render.js (CS_GEETIKA_COPY) for
// bots that do not run JavaScript; scripts/render-cs-geetika.test.mjs fails if
// the two copies drift apart.
export const ABOUT_SEO = {
  title: `About | ${PROFILE.name}, ${PROFILE.designation}`,
  description: `${PROFILE.name}, ${PROFILE.designation}. Individual professional profile focused on company law and corporate compliance.`,
};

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

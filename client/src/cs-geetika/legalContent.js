// Disclaimer and Useful Links pages. Wording and link list are owner/reviewer-approved (2026-12-19):
// do not edit casually. Hand-mirrored in client/api/render.js (CS_GEETIKA_COPY) for bots that do not
// run JavaScript; scripts/cs-legal-pages.test.mjs fails if the two copies drift apart.
//
// Rules for this file: no mention of a Certificate of Practice, no contact email, no practice-service
// claim, no shop brand, no competitor links, homepage URLs only (no deep links).

export const DISCLAIMER_PAGE = {
  title: "Disclaimer",
  seo: {
    title: "Disclaimer | CS Geetika Mittal, Associate Member, ICSI (ACS)",
    description:
      "Disclaimer for the individual professional profile of CS Geetika Mittal, Associate Member, ICSI (ACS).",
  },
  bullets: [
    "Geetika Mittal is an Associate Member of the Institute of Company Secretaries of India (ICSI) (ACS).",
    "This website is an individual professional profile and does not represent a practising Company Secretary firm or offer professional practice services.",
    "It is not an official website of ICSI and is not affiliated with, approved by or endorsed by ICSI.",
    "The information here is general. It is not professional or legal advice.",
    "External links open other websites controlled by others. Listing a link is not an endorsement or a statement of affiliation.",
  ],
};

export const LINKS_PAGE = {
  title: "Useful Links",
  seo: {
    title: "Useful Links | CS Geetika Mittal, Associate Member, ICSI (ACS)",
    description:
      "Links to external websites of government departments, regulators, statutory bodies and professional organisations, shared for general information.",
  },
  notice:
    "The links provided on this page are to external websites of government departments, regulatory authorities, statutory bodies and professional organisations. They are shared solely for general information and convenience. This website is not affiliated with, sponsored by, or endorsed by these organisations. This website does not control or guarantee the accuracy, completeness or availability of information on external websites. Users should refer to the respective official websites for the latest information and applicable requirements.",
  groups: [
    {
      title: "Professional Institutes",
      links: [
        { name: "Institute of Company Secretaries of India (ICSI)", url: "https://www.icsi.edu/" },
        { name: "Institute of Chartered Accountants of India (ICAI)", url: "https://www.icai.org/" },
        { name: "Institute of Cost Accountants of India (ICMAI)", url: "https://icmai.in/" },
      ],
    },
    {
      title: "Corporate Affairs and Tribunals",
      links: [
        { name: "Ministry of Corporate Affairs (MCA)", url: "https://www.mca.gov.in/" },
        { name: "National Company Law Tribunal (NCLT)", url: "https://nclt.gov.in/" },
        { name: "National Company Law Appellate Tribunal (NCLAT)", url: "https://nclat.nic.in/" },
      ],
    },
    {
      title: "Insolvency and Bankruptcy",
      links: [{ name: "Insolvency and Bankruptcy Board of India (IBBI)", url: "https://ibbi.gov.in/" }],
    },
    {
      title: "Taxation",
      links: [
        { name: "GST Portal", url: "https://www.gst.gov.in/" },
        { name: "Income Tax Department", url: "https://www.incometax.gov.in/" },
        { name: "Central Board of Indirect Taxes and Customs (CBIC)", url: "https://www.cbic.gov.in/" },
      ],
    },
    {
      title: "Financial Regulators",
      links: [
        { name: "Securities and Exchange Board of India (SEBI)", url: "https://www.sebi.gov.in/" },
        { name: "Reserve Bank of India (RBI)", url: "https://www.rbi.org.in/" },
      ],
    },
    {
      title: "Competition and Intellectual Property",
      links: [
        { name: "Competition Commission of India (CCI)", url: "https://cci.gov.in/" },
        { name: "IP India", url: "https://ipindia.gov.in/" },
      ],
    },
    {
      title: "Labour and Social Security",
      links: [
        { name: "Employees' Provident Fund Organisation (EPFO)", url: "https://www.epfo.gov.in/" },
        { name: "Employees' State Insurance Corporation (ESIC)", url: "https://www.esic.gov.in/" },
        { name: "Ministry of Labour & Employment", url: "https://www.labour.gov.in/" },
      ],
    },
    {
      title: "Trade and MSME",
      links: [
        { name: "Directorate General of Foreign Trade (DGFT)", url: "https://www.dgft.gov.in/" },
        { name: "Udyam Registration", url: "https://udyamregistration.gov.in/" },
      ],
    },
  ],
};

// "https://www.icsi.edu/" -> "icsi.edu" (shown under each link).
export const linkHost = (url) => new URL(url).hostname.replace(/^www\./, "");

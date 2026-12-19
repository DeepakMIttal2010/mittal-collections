import { Helmet } from "react-helmet-async";

import { BASE_PATH, OG_IMAGE_PATH, PROFILE, SITE_ORIGIN } from "./content";

// Own SEO component on purpose: the shop's <Seo> appends "Mittal Collections"
// to every title and uses shop defaults, which would be wrong here.
// Pass `title` for inner pages ("Contact | Name, Designation") or `fullTitle`
// to set the whole title (homepage).
// `minimalLd`: Person with name, job title and url only (no email/phone/address), for the legal pages.
function CsSeo({ title, fullTitle: fullTitleProp, description, path = "", minimalLd = false }) {
  const url = `${SITE_ORIGIN}${BASE_PATH}${path}`;
  const fullTitle = fullTitleProp || `${title} | ${PROFILE.name}, ${PROFILE.designation}`;
  const jsonLd = minimalLd
    ? {
        "@context": "https://schema.org",
        "@type": "Person",
        name: PROFILE.name,
        jobTitle: PROFILE.designation,
        url: `${SITE_ORIGIN}${BASE_PATH}`,
        description,
      }
    : {
        "@context": "https://schema.org",
        "@type": "Person",
        name: PROFILE.name,
        jobTitle: PROFILE.designation,
        email: PROFILE.email,
        telephone: `+${PROFILE.phone}`,
        address: { "@type": "PostalAddress", addressLocality: "Ghaziabad", addressRegion: "Uttar Pradesh", addressCountry: "IN" },
        url: `${SITE_ORIGIN}${BASE_PATH}`,
        description,
      };
  return (
    <Helmet>
      <html lang="en" />
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={PROFILE.name} />
      <meta property="og:image" content={`${SITE_ORIGIN}${OG_IMAGE_PATH}`} />
      <meta property="og:image:alt" content={fullTitle} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={`${SITE_ORIGIN}${OG_IMAGE_PATH}`} />
      <script type="application/ld+json">
        {JSON.stringify(jsonLd).replace(/</g, "\\u003c")}
      </script>
    </Helmet>
  );
}

export default CsSeo;

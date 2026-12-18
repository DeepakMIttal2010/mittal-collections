import CsContactCards from "./CsContactCards";
import CsSeo from "./CsSeo";
import { CONTACT_NOTE, CONTACT_SEO, PROFILE } from "./content";

// Plain contact details only: no enquiry form, booking or service pitch
// (practice services are not offered; see content.js).
function CsContact() {
  return (
    <>
      <CsSeo title="Contact" path="/contact" description={CONTACT_SEO.description} />
      <section className="cs-hero">
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <p className="cs-eyebrow text-[var(--cs-gold-soft)]">Get in touch</p>
          <h1 className="cs-serif cs-fade-up mt-3 text-4xl sm:text-5xl font-semibold">Contact</h1>
          <span className="cs-rule mt-5" />
          <p className="mt-5 text-slate-200">
            {PROFILE.name} <span className="text-[var(--cs-gold-soft)]">·</span> {PROFILE.designation}
          </p>
        </div>
      </section>
      <section className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <CsContactCards />
        <p className="mt-8 text-sm text-[var(--cs-muted)]">{CONTACT_NOTE}</p>
      </section>
    </>
  );
}

export default CsContact;

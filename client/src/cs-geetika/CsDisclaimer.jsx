import CsSeo from "./CsSeo";
import { PROFILE } from "./content";
import { DISCLAIMER_PAGE } from "./legalContent";

// Approved disclaimer text only (legalContent.js). No contact email, no practice-service claim.
function CsDisclaimer() {
  return (
    <>
      <CsSeo title={DISCLAIMER_PAGE.title} path="/disclaimer" description={DISCLAIMER_PAGE.seo.description} minimalLd />
      <section className="cs-hero">
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <h1 className="cs-serif cs-fade-up text-4xl sm:text-5xl font-semibold">{DISCLAIMER_PAGE.title}</h1>
          <span className="cs-rule mt-5" />
          <p className="mt-5 text-slate-200">
            {PROFILE.name} <span className="text-[var(--cs-gold-soft)]">·</span> {PROFILE.designation}
          </p>
        </div>
      </section>
      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <ul className="space-y-5">
          {DISCLAIMER_PAGE.bullets.map((text) => (
            <li key={text} className="cs-card flex gap-4 p-5 sm:p-6">
              <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--cs-gold)]" />
              <p className="text-[var(--cs-ink)] leading-relaxed">{text}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default CsDisclaimer;

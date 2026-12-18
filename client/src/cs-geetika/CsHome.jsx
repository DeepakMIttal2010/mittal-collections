import { Link } from "react-router-dom";

import CsContactCards from "./CsContactCards";
import CsMonogram from "./CsMonogram";
import CsSeo from "./CsSeo";
import { BASE_PATH, HOME_SEO, PROFILE } from "./content";

function SectionHeading({ eyebrow, children, dark = false }) {
  return (
    <div>
      <p className={`cs-eyebrow ${dark ? "text-[var(--cs-gold-soft)]" : "text-[var(--cs-gold)]"}`}>{eyebrow}</p>
      <h2 className={`cs-serif mt-2 text-3xl sm:text-4xl font-semibold ${dark ? "text-white" : "text-[var(--cs-navy)]"}`}>
        {children}
      </h2>
      <span className="cs-rule mt-4" />
    </div>
  );
}

// Homepage = About. One page: hero, about, qualifications, professional
// profile, contact. Facts come only from content.js (owner-verified).
function CsHome() {
  return (
    <>
      <CsSeo fullTitle={HOME_SEO.title} description={HOME_SEO.description} />

      <section className="cs-hero" aria-labelledby="cs-hero-title">
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid gap-10 md:grid-cols-[1.4fr_1fr] items-center">
          <div className="order-2 md:order-1">
            <p className="cs-eyebrow cs-fade-up text-[var(--cs-gold-soft)]">Individual professional profile</p>
            <h1 id="cs-hero-title" className="cs-serif cs-fade-up cs-d1 mt-3 text-4xl sm:text-5xl lg:text-6xl font-semibold leading-tight">
              {PROFILE.name}
            </h1>
            <p className="cs-fade-up cs-d1 mt-3 text-lg text-[var(--cs-gold-soft)]">{PROFILE.designation}</p>
            <span className="cs-rule mt-6" />
            <p className="cs-fade-up cs-d2 mt-6 max-w-xl text-lg text-slate-200 leading-relaxed">{PROFILE.tagline}</p>
            <p className="cs-fade-up cs-d2 mt-4 flex items-center gap-2 text-sm text-slate-300">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
                <circle cx="12" cy="9.5" r="2.5" />
              </svg>
              {PROFILE.city}
            </p>
            <div className="cs-fade-up cs-d2 mt-8">
              <Link to={`${BASE_PATH}/contact`} className="cs-btn cs-btn-gold">
                Contact
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </div>
          <div className="order-1 md:order-2 flex justify-center md:justify-end">
            <CsMonogram className="cs-fade-up w-44 sm:w-56 md:w-72" />
          </div>
        </div>
      </section>

      <section id="about" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid gap-8 md:grid-cols-[1fr_1.6fr]">
        <SectionHeading eyebrow="About">Geetika Mittal</SectionHeading>
        <div className="space-y-4 text-lg leading-relaxed text-[var(--cs-ink)]">
          {PROFILE.about.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </section>

      <section className="bg-[var(--cs-ivory-2)]" aria-labelledby="cs-qual-title">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
          <div id="cs-qual-title">
            <SectionHeading eyebrow="Credentials">Qualifications</SectionHeading>
          </div>
          <ul className="mt-10 grid gap-6 sm:grid-cols-2">
            {PROFILE.qualifications.map((q, i) => (
              <li key={q.title} className="cs-card p-6 sm:p-8">
                <span className="cs-serif text-4xl font-semibold text-[var(--cs-gold)]" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="cs-serif mt-3 text-xl sm:text-2xl font-semibold text-[var(--cs-navy)]">{q.title}</h3>
                {q.detail && <p className="mt-2 text-[var(--cs-muted)]">{q.detail}</p>}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20" aria-labelledby="cs-profile-title">
        <div id="cs-profile-title">
          <SectionHeading eyebrow="Professional profile">Areas of focus</SectionHeading>
        </div>
        <ul className="mt-10 divide-y divide-[#e6dfcf] border-y border-[#e6dfcf]">
          {PROFILE.interests.map((t, i) => (
            <li key={t} className="flex items-baseline gap-5 py-6 sm:py-8">
              <span className="cs-serif text-2xl text-[var(--cs-gold)]" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="cs-serif text-2xl sm:text-4xl text-[var(--cs-navy)]">{t}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-[var(--cs-navy)]" aria-labelledby="cs-contact-title">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
          <div id="cs-contact-title">
            <SectionHeading eyebrow="Contact" dark>
              Get in touch
            </SectionHeading>
          </div>
          <div className="mt-10">
            <CsContactCards tone="dark" />
          </div>
          <Link to={`${BASE_PATH}/contact`} className="cs-btn cs-btn-ghost mt-8">
            Contact page
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
      </section>
    </>
  );
}

export default CsHome;

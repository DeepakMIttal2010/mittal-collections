import CsSeo from "./CsSeo";
import { PROFILE } from "./content";
import { LINKS_PAGE, linkHost } from "./legalContent";

// External websites, homepages only. Text links (no logos or emblems), hostname shown under each link.
function CsLinks() {
  return (
    <>
      <CsSeo title={LINKS_PAGE.title} path="/links" description={LINKS_PAGE.seo.description} minimalLd />
      <section className="cs-hero">
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <h1 className="cs-serif cs-fade-up text-4xl sm:text-5xl font-semibold">{LINKS_PAGE.title}</h1>
          <span className="cs-rule mt-5" />
          <p className="mt-5 text-slate-200">
            {PROFILE.name} <span className="text-[var(--cs-gold-soft)]">·</span> {PROFILE.designation}
          </p>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-10 sm:pt-12">
        <p className="rounded-lg border-l-4 border-[var(--cs-gold)] bg-[var(--cs-ivory-2)] p-4 sm:p-5 text-sm sm:text-base leading-relaxed text-[var(--cs-ink)]">
          {LINKS_PAGE.notice}
        </p>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-10">
        {LINKS_PAGE.groups.map((group) => (
          <section key={group.title} aria-labelledby={`cs-links-${group.title.replace(/\W+/g, "-").toLowerCase()}`}>
            <h2
              id={`cs-links-${group.title.replace(/\W+/g, "-").toLowerCase()}`}
              className="cs-serif text-2xl font-semibold text-[var(--cs-navy)]"
            >
              {group.title}
            </h2>
            <span className="cs-rule mt-3" />
            <ul className="mt-5 grid gap-4 sm:grid-cols-2">
              {group.links.map((link) => (
                <li key={link.url}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cs-card block h-full p-4 sm:p-5"
                  >
                    <span className="block font-medium text-[var(--cs-navy)] underline-offset-2 hover:underline">
                      {link.name}
                    </span>
                    <span className="mt-1 block text-sm text-[var(--cs-muted)]">{linkHost(link.url)}</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

export default CsLinks;

import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";

import { BASE_PATH, PROFILE } from "./content";

// Shown for any unknown URL under /cs-geetika-mittal. Own branding, no shop header/footer.
function CsNotFound() {
  return (
    <section className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center">
      <Helmet>
        <html lang="en" />
        <title>{`Page not found | ${PROFILE.name}`}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <p className="cs-eyebrow text-[var(--cs-gold-text)]">404</p>
      <h1 className="cs-serif mt-2 text-3xl sm:text-4xl font-semibold text-[var(--cs-navy)]">Page not found</h1>
      <span className="cs-rule mt-4 mx-auto" />
      <p className="mt-6 text-[var(--cs-muted)]">The page you are looking for does not exist on this website.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to={BASE_PATH} className="cs-btn cs-btn-gold">Go to the home page</Link>
        <Link to={`${BASE_PATH}/contact`} className="cs-btn border border-[var(--cs-navy)] text-[var(--cs-navy)]">
          Contact
        </Link>
      </div>
    </section>
  );
}

export default CsNotFound;

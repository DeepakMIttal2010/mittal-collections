import { Link } from "react-router-dom";

import CsSeo from "./CsSeo";
import { ABOUT_SEO, BASE_PATH, PRACTICE_SERVICES_ENABLED, PROFILE } from "./content";

function CsAbout() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <CsSeo title="About" description={ABOUT_SEO.description} />
      <h1 className="text-3xl font-bold text-indigo-900">{PROFILE.name}</h1>
      <p className="mt-1 text-slate-500">
        {PROFILE.designation}
        {PROFILE.membership ? ` · ${PROFILE.membership}` : ""}
        {PROFILE.city ? ` · ${PROFILE.city}` : ""}
      </p>
      <p className="mt-4 text-lg text-slate-700">{PROFILE.tagline}</p>
      <div className="mt-6 space-y-4 text-slate-700 leading-relaxed">
        {PROFILE.about.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
      {PROFILE.highlights.length > 0 && (
        <ul className="mt-6 list-disc pl-5 space-y-1 text-slate-700">
          {PROFILE.highlights.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      )}
      {PRACTICE_SERVICES_ENABLED && (
        <Link
          to={`${BASE_PATH}/services`}
          className="inline-block mt-8 rounded bg-indigo-900 px-5 py-2.5 text-white font-medium hover:bg-indigo-800"
        >
          View services
        </Link>
      )}
    </div>
  );
}

export default CsAbout;

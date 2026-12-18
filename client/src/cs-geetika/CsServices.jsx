import CsSeo from "./CsSeo";
import { PROFILE, SERVICES } from "./content";

function CsServices() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-12">
      <CsSeo
        title="Services"
        path="/services"
        description={`Company incorporation, ROC annual compliance, board meetings, LLP compliance and advisory services by ${PROFILE.name}.`}
      />
      <h1 className="text-3xl font-bold text-indigo-900">Services</h1>
      <p className="mt-2 text-slate-600">Secretarial and company law compliance support.</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {SERVICES.map((s) => (
          <section key={s.title} className="rounded-lg border border-slate-200 p-5">
            <h2 className="font-semibold text-indigo-900">{s.title}</h2>
            <p className="mt-2 text-sm text-slate-700 leading-relaxed">{s.text}</p>
          </section>
        ))}
      </div>
    </div>
  );
}

export default CsServices;

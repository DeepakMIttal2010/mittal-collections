import CsSeo from "./CsSeo";
import { CONTACT_NOTE, CONTACT_SEO, PROFILE } from "./content";

const rows = [
  { label: "Email", value: PROFILE.email, href: `mailto:${PROFILE.email}` },
  { label: "Phone", value: PROFILE.phoneDisplay, href: `tel:+${PROFILE.phone}` },
  {
    label: "WhatsApp",
    value: PROFILE.phoneDisplay,
    href: `https://wa.me/${PROFILE.phone}`,
    external: true,
  },
];

// Plain contact details only: no enquiry form, booking or service pitch
// (practice services are not offered; see content.js).
function CsContact() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <CsSeo title="Contact" path="/contact" description={CONTACT_SEO.description} />
      <h1 className="text-3xl font-bold text-indigo-900">Contact</h1>
      <p className="mt-2 text-slate-600">
        {PROFILE.name} &middot; {PROFILE.designation}
      </p>
      <dl className="mt-8 divide-y divide-slate-200 rounded-lg border border-slate-200">
        {rows.map((r) => (
          <div key={r.label} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <dt className="font-medium text-slate-700">{r.label}</dt>
            <dd>
              <a
                href={r.href}
                {...(r.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="text-indigo-900 underline underline-offset-2 hover:text-indigo-700"
              >
                {r.value}
              </a>
            </dd>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <dt className="font-medium text-slate-700">Location</dt>
          <dd className="text-slate-800">{PROFILE.city}</dd>
        </div>
      </dl>
      <p className="mt-6 text-sm text-slate-500">{CONTACT_NOTE}</p>
    </div>
  );
}

export default CsContact;

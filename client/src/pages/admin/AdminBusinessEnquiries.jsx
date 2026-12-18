import { useCallback, useEffect, useState } from "react";

import {
  listBusinessEnquiries,
  getBusinessEnquiry,
  updateBusinessEnquiry,
  addBusinessEnquiryNote,
} from "../../services/adminBusinessEnquiryService";

const STATUSES = [
  "New",
  "Contacted",
  "Requirement Discussed",
  "Quotation Sent",
  "Converted",
  "Not Interested",
  "Closed",
];

const TYPE_LABEL = { WEBSITE: "Website", SELLER: "Seller" };
const fmt = (d) => (d ? new Date(d).toLocaleString("en-IN") : "—");
const input = "border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white";

function Detail({ id, onClose, onChanged }) {
  const [enquiry, setEnquiry] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [follow, setFollow] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await getBusinessEnquiry(id);
    if (res.success) {
      setEnquiry(res.enquiry);
      setFollow(res.enquiry.followUpDate ? res.enquiry.followUpDate.slice(0, 10) : "");
    } else setError(res.message || "Unable to load");
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn) => {
    setBusy(true);
    setError("");
    const res = await fn();
    setBusy(false);
    if (!res.success) setError(res.message || "Failed");
    else {
      await load();
      onChanged();
    }
  };

  if (!enquiry) return <div className="p-4 text-sm text-slate-500">{error || "Loading…"}</div>;
  const d = enquiry.details || {};
  const line = (label, value) =>
    value ? (
      <div className="flex gap-3 py-1">
        <dt className="w-40 flex-none text-slate-500">{label}</dt>
        <dd className="text-slate-900 break-words whitespace-pre-line">{value}</dd>
      </div>
    ) : null;

  return (
    <div className="border border-slate-200 rounded-xl bg-white p-5 mt-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-lg font-semibold">{enquiry.referenceNo}</h2>
          <p className="text-xs text-slate-500">Received {fmt(enquiry.createdAt)} · {TYPE_LABEL[enquiry.enquiryType]}</p>
        </div>
        <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-900" aria-label="Close details">✕ Close</button>
      </div>

      {enquiry.possibleDuplicateOf && (
        <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 mb-3">
          The same mobile number sent an enquiry earlier (last 30 days). Check before replying.
        </p>
      )}
      {enquiry.notification?.status !== "sent" && (
        <p className="text-sm bg-slate-50 border border-slate-200 text-slate-700 rounded-lg px-3 py-2 mb-3">
          Owner alert email: {enquiry.notification?.status || "pending"}
          {enquiry.notification?.errorType ? ` (${enquiry.notification.errorType})` : ""}
        </p>
      )}

      <dl className="text-sm mb-4">
        {line("Name", enquiry.name)}
        {line("Mobile", enquiry.mobile)}
        {line("Email", enquiry.email)}
        {line("Business", enquiry.businessName)}
        {line("Category", enquiry.businessCategoryOther ? `${enquiry.businessCategory} (${enquiry.businessCategoryOther})` : enquiry.businessCategory)}
        {line("City / State", `${enquiry.city}, ${enquiry.state}`)}
        {line("About the business", enquiry.description)}
        {line("Message", enquiry.message)}
        {line("Has website", d.hasWebsite)}
        {line("Has domain", d.hasDomain)}
        {line("Product category", d.productCategory)}
        {line("Approx. products", d.approxProducts)}
        {line("Business type", d.businessType)}
        {line("Requirements", d.requirements)}
        {line("Language", enquiry.lang)}
        {line("Consent", enquiry.consent?.accepted ? `Given ${fmt(enquiry.consent.at)} (notice ${enquiry.consent.noticeVersion})` : "")}
      </dl>

      <div className="grid sm:grid-cols-2 gap-4 mb-4">
        <label className="text-sm">
          <span className="block text-slate-600 mb-1">Status</span>
          <select
            className={`${input} w-full`}
            value={enquiry.status}
            disabled={busy}
            onChange={(e) => act(() => updateBusinessEnquiry(id, { status: e.target.value, expectedStatus: enquiry.status }))}
          >
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <div className="text-sm">
          <label htmlFor="bq-follow" className="block text-slate-600 mb-1">Follow-up date</label>
          <div className="flex gap-2">
            <input id="bq-follow" type="date" className={`${input} flex-1`} value={follow} onChange={(e) => setFollow(e.target.value)} />
            <button disabled={busy} className="px-3 py-2 rounded-lg bg-blue-900 text-white text-sm disabled:opacity-60" onClick={() => act(() => updateBusinessEnquiry(id, { followUpDate: follow || null }))}>
              Save
            </button>
          </div>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}

      <h3 className="font-semibold text-sm mb-2">Internal notes</h3>
      <ul className="space-y-2 mb-3 text-sm">
        {(enquiry.internalNotes || []).length === 0 && <li className="text-slate-500">No notes yet.</li>}
        {(enquiry.internalNotes || []).map((n, i) => (
          <li key={i} className="bg-slate-50 rounded-lg px-3 py-2">
            <p className="whitespace-pre-line">{n.text}</p>
            <p className="text-xs text-slate-500 mt-1">{n.byName} · {fmt(n.at)}</p>
          </li>
        ))}
      </ul>
      <div className="flex gap-2 mb-5">
        <textarea aria-label="New internal note" rows={2} className={`${input} flex-1 resize-none`} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        <button
          disabled={busy || !note.trim()}
          className="px-4 rounded-lg bg-slate-800 text-white text-sm disabled:opacity-50"
          onClick={() => act(async () => {
            const res = await addBusinessEnquiryNote(id, note);
            if (res.success) setNote("");
            return res;
          })}
        >
          Add note
        </button>
      </div>

      <h3 className="font-semibold text-sm mb-2">Status history</h3>
      <ul className="text-sm space-y-1">
        {(enquiry.statusHistory || []).map((h, i) => (
          <li key={i} className="text-slate-700">
            {h.from ? `${h.from} → ` : ""}<strong>{h.to}</strong>{" "}
            <span className="text-xs text-slate-500">· {h.byName || "system"} · {fmt(h.at)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AdminBusinessEnquiries() {
  const [filters, setFilters] = useState({ search: "", type: "", status: "", city: "", state: "" });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ enquiries: [], total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await listBusinessEnquiries({ ...applied, page });
    setLoading(false);
    if (res.success) {
      setData(res);
      setError("");
    } else setError(res.message || "Unable to load enquiries");
  }, [applied, page]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = (e) => {
    e.preventDefault();
    setPage(1);
    setApplied(filters);
  };
  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div>
      <h1 className="text-2xl font-bold mb-1">Business Enquiries</h1>
      <p className="text-sm text-slate-500 mb-4">{data.total} enquiries</p>

      <form onSubmit={submit} className="flex flex-wrap gap-2 mb-4">
        <input aria-label="Search" className={`${input} flex-1 min-w-[200px]`} placeholder="Search name, mobile, business" value={filters.search} onChange={setF("search")} />
        <select aria-label="Type" className={input} value={filters.type} onChange={setF("type")}>
          <option value="">All types</option>
          <option value="WEBSITE">Website</option>
          <option value="SELLER">Seller</option>
        </select>
        <select aria-label="Status" className={input} value={filters.status} onChange={setF("status")}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input aria-label="City" className={`${input} w-32`} placeholder="City" value={filters.city} onChange={setF("city")} />
        <input aria-label="State" className={`${input} w-40`} placeholder="State" value={filters.state} onChange={setF("state")} />
        <button className="px-4 py-2 rounded-lg bg-blue-900 text-white text-sm">Filter</button>
      </form>

      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}

      <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600">
            <tr>
              <th className="p-3">Reference</th>
              <th className="p-3">Name / Business</th>
              <th className="p-3">City</th>
              <th className="p-3">Type</th>
              <th className="p-3">Status</th>
              <th className="p-3">Received</th>
            </tr>
          </thead>
          <tbody>
            {!loading && data.enquiries.length === 0 && (
              <tr><td colSpan={6} className="p-6 text-center text-slate-500">No enquiries found.</td></tr>
            )}
            {data.enquiries.map((e) => (
              <tr key={e._id} onClick={() => setOpenId(e._id)} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                <td className="p-3 font-mono text-xs">
                  <button className="underline" onClick={(ev) => { ev.stopPropagation(); setOpenId(e._id); }}>{e.referenceNo}</button>
                  {e.possibleDuplicate && <span title="Same mobile enquired earlier" className="ml-1 text-amber-600">⚠</span>}
                  {e.notificationStatus !== "sent" && <span title={`Alert email: ${e.notificationStatus}`} className="ml-1 text-slate-400">✉</span>}
                </td>
                <td className="p-3"><div>{e.name}</div><div className="text-xs text-slate-500">{e.businessName}</div></td>
                <td className="p-3">{e.city}, {e.state}</td>
                <td className="p-3">{TYPE_LABEL[e.enquiryType]}</td>
                <td className="p-3">{e.status}</td>
                <td className="p-3 whitespace-nowrap">{fmt(e.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.pages > 1 && (
        <div className="flex items-center gap-3 mt-3 text-sm">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 border rounded-lg disabled:opacity-40">Previous</button>
          <span>Page {page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 border rounded-lg disabled:opacity-40">Next</button>
        </div>
      )}

      {openId && <Detail key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}

export default AdminBusinessEnquiries;

import { useEffect, useState } from "react";
import { FaLaptopCode } from "react-icons/fa";

import { getAcVisitReport } from "../../services/adminAcVisitService";
import { getCurrentAdminUser } from "../../services/authService";

// Visit log for the Accounting Services pages (/accounting-services and /hi/accounting-services):
// how many people came, which pages they saw and which campaign link brought
// them. Full Admin only (the server refuses anyone else); read-only.
// Bots/datacenter traffic and owner/staff browsers are not counted. No IP,
// city, user id, email or phone is stored.

const RANGES = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
];

const dateTime = (value) =>
  value ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "";

function Stat({ label, value, hint }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-3xl font-bold text-slate-800 mt-1">{value}</p>
      {hint && <p className="text-xs text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

function Table({ title, columns, rows, empty = "No data in this range" }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
      <h2 className="px-4 py-3 text-sm font-semibold text-slate-700 border-b border-slate-100">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-400">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                {columns.map((c) => (
                  <th key={c.key} className={`px-4 py-2 font-medium ${c.right ? "text-right" : ""}`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="border-t border-slate-100">
                  {columns.map((c) => (
                    <td key={c.key} className={`px-4 py-2 text-slate-700 ${c.right ? "text-right tabular-nums" : ""}`}>
                      {c.render ? c.render(row) : row[c.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AcVisitsView() {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    setLoading(true);
    getAcVisitReport({ from: from.toISOString(), to: to.toISOString() }).then((res) => {
      if (cancelled) return;
      if (res.success) {
        setReport(res);
        setError("");
      } else {
        setError(res.message || "Unable to load the report");
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [days]);

  return (
    <div className="p-4 md:p-6">
      <div className="flex items-center gap-3 mb-1">
        <FaLaptopCode className="text-slate-500" />
        <h1 className="text-2xl font-bold text-slate-800">Accounting Site Visits</h1>
      </div>
      <p className="text-sm text-slate-500 mb-5">
        Visitors to the Accounting Services pages (<code>/accounting-services</code> and <code>/hi/accounting-services</code>). Bots and your
        own signed-in browsers are not counted; no IP address or city is stored. A &quot;visit&quot; is one browsing
        session; a &quot;visitor&quot; is one browser. Campaign comes from the link&apos;s utm_source, utm_medium and
        utm_campaign tags. Entries are set to expire after about 1 year.
      </p>

      <p className="text-xs text-slate-500 mb-5">
        Visit and page-view figures may include duplicate or automated requests that bypass traffic filters.
      </p>

      <div className="mb-5 flex flex-wrap gap-2">
        {RANGES.map((r) => (
          <button
            key={r.days}
            type="button"
            onClick={() => setDays(r.days)}
            className={`text-sm rounded-lg px-3 py-1.5 border ${days === r.days ? "bg-blue-900 text-white border-blue-900" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}
      {loading && !report && <p className="text-sm text-slate-500">Loading…</p>}

      {report && (
        <div className={loading ? "opacity-60" : ""}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
            <Stat label="Unique visitors" value={report.totals.uniqueVisitors} hint="distinct browsers" />
            <Stat label="Visits" value={report.totals.visits} hint="browsing sessions" />
            <Stat label="Page views" value={report.totals.pageViews} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Table
              title="Pages viewed"
              columns={[
                { key: "path", label: "Page" },
                { key: "views", label: "Views", right: true },
                { key: "visitors", label: "Visitors", right: true },
              ]}
              rows={report.byPage}
            />
            <Table
              title="By day (IST)"
              columns={[
                { key: "date", label: "Date" },
                { key: "pageViews", label: "Page views", right: true },
                { key: "visitors", label: "Visitors", right: true },
              ]}
              rows={report.byDay}
            />
            <Table
              title="Campaigns (visits by link tags)"
              empty="No campaign-tagged visits in this range"
              columns={[
                { key: "campaign", label: "Campaign" },
                { key: "source", label: "Source" },
                { key: "medium", label: "Medium" },
                { key: "visits", label: "Visits", right: true },
                { key: "visitors", label: "Visitors", right: true },
              ]}
              rows={report.byCampaign || []}
            />
            <Table
              title="Where visitors came from"
              columns={[
                { key: "referrer", label: "Source" },
                { key: "visitors", label: "Visitors", right: true },
              ]}
              rows={report.byReferrer}
            />
            <Table
              title="Device and country"
              columns={[
                { key: "label", label: "Type" },
                { key: "visitors", label: "Visitors", right: true },
              ]}
              rows={[
                ...report.byDevice.map((d) => ({ label: d.device, visitors: d.visitors })),
                ...report.byCountry.map((c) => ({ label: `Country: ${c.country}`, visitors: c.visitors })),
              ]}
            />
          </div>

          <div className="mt-5">
            <Table
              title="Latest 50 page views"
              columns={[
                { key: "at", label: "Time (IST)", render: (r) => dateTime(r.at) },
                { key: "path", label: "Page" },
                { key: "device", label: "Device" },
                { key: "country", label: "Country" },
                { key: "referrer", label: "Came from", render: (r) => (r.entry ? r.referrer : "") },
                { key: "campaign", label: "Campaign" },
                { key: "visitor", label: "Visitor tag" },
              ]}
              rows={report.recent}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function AccessRestricted() {
  return (
    <div className="p-6">
      <h1 className="text-xl font-bold text-slate-800 mb-2">Access restricted</h1>
      <p className="text-slate-600">The Accounting site visit log is available to the Full Admin only.</p>
    </div>
  );
}

function AdminAcVisits() {
  const user = getCurrentAdminUser();
  const isFullAdmin = user?.role === "admin" && !user?.adminRole;
  return isFullAdmin ? <AcVisitsView /> : <AccessRestricted />;
}

export default AdminAcVisits;

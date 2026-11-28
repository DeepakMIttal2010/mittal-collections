import { useEffect, useState } from "react";
import Papa from "papaparse";

import { getLoyaltyDetails } from "../../services/adminService";

// SC-1: the list behind a Loyalty & Referral tile on the Reports page.
// From/To (IST days) start at the page's range; "now" tiles are
// snapshots, so their dates are disabled (D4). Rows per page 25/50/100,
// newest first (D5). Export CSV fetches every filtered row from the
// server (capped at 5,000 there, D2). Email/phone columns appear only
// when the server says this viewer may see them (D3) -- the server
// leaves those fields out otherwise, this just hides empty columns.

const PAGE_SIZES = [25, 50, 100];
const SORTS = [
  { value: "date:desc", label: "Newest first" },
  { value: "date:asc", label: "Oldest first" },
  { value: "points:desc", label: "Most points" },
  { value: "points:asc", label: "Fewest points" },
];

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })
    : "—";

const showPoints = (value) => (value === null || value === undefined ? "—" : value.toLocaleString("en-IN"));

const inputClass = "border border-slate-300 rounded-lg px-2 py-1.5 text-sm disabled:bg-slate-100 disabled:text-slate-400";

function LoyaltyDetailModal({ metric, title, initialRange, onClose }) {
  const [draft, setDraft] = useState({ ...initialRange, search: "" });
  const [applied, setApplied] = useState({ ...initialRange, search: "" });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [sortKey, setSortKey] = useState("date:desc");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");

  const [sort, order] = sortKey.split(":");
  const snapshot = result?.snapshot === true;
  const piiAllowed = result?.piiAllowed === true;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getLoyaltyDetails({ metric, ...applied, page, limit, sort, order }).then((data) => {
      if (cancelled) return;
      if (data.success) {
        setResult(data);
        setError("");
      } else {
        setError(data.message || "Unable to load the details");
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [metric, applied, page, limit, sort, order]);

  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));

  const apply = (event) => {
    event.preventDefault();
    setPage(1);
    setApplied({ ...draft });
  };

  const exportCsv = async () => {
    setExporting(true);
    setNotice("");
    const data = await getLoyaltyDetails({ metric, ...applied, sort, order, limit, exportAll: true });
    setExporting(false);
    if (!data.success) {
      setNotice(data.message || "Export failed");
      return;
    }
    const csv = Papa.unparse(
      data.rows.map((row) => ({
        Date: row.date ? new Date(row.date).toISOString() : "",
        Customer: row.customer?.name || "",
        ...(data.piiAllowed && { Email: row.customer?.email || "", Phone: row.customer?.mobile || "" }),
        ...(metric === "referralSignups" && { "Referred by": row.referrer?.name || "" }),
        Order: row.order?.id || "",
        Points: row.points ?? "",
        Type: row.type || "",
        Note: row.description || "",
      })),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `loyalty-${metric}${snapshot ? "" : `-${applied.startDate}-to-${applied.endDate}`}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    if (data.truncated) {
      setNotice(`Only the first ${data.rows.length.toLocaleString("en-IN")} of ${data.total.toLocaleString("en-IN")} records were exported. Narrow the dates to export the rest.`);
    }
  };

  const rows = result?.rows || [];
  const totalPages = result?.totalPages || 1;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white rounded-xl shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="font-bold text-slate-900">{title}</h3>
            {result && (
              <p className="text-xs text-slate-500">
                {result.total.toLocaleString("en-IN")} records
                {result.totalPoints !== null && result.totalPoints !== undefined
                  ? ` · ${result.totalPoints.toLocaleString("en-IN")} points`
                  : ""}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportCsv}
              disabled={exporting || loading}
              className="text-sm border border-slate-300 rounded-lg px-3 py-1.5 disabled:opacity-50"
            >
              {exporting ? "Preparing..." : "Export CSV"}
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="text-slate-500 text-xl px-2">
              ×
            </button>
          </div>
        </div>

        <form onSubmit={apply} className="flex flex-wrap items-end gap-3 px-5 py-3 border-b border-slate-100">
          <label className="text-xs text-slate-600 flex flex-col gap-1">
            From
            <input type="date" className={inputClass} value={draft.startDate || ""} onChange={set("startDate")} disabled={snapshot} />
          </label>
          <label className="text-xs text-slate-600 flex flex-col gap-1">
            To
            <input type="date" className={inputClass} value={draft.endDate || ""} onChange={set("endDate")} disabled={snapshot} />
          </label>
          <label className="text-xs text-slate-600 flex flex-col gap-1">
            Search
            <input
              type="search"
              className={inputClass}
              placeholder={piiAllowed ? "Name, email, phone or ID" : "Customer name or ID"}
              value={draft.search}
              onChange={set("search")}
            />
          </label>
          <button type="submit" className="bg-blue-900 text-white text-sm font-semibold rounded-lg px-3 py-1.5">
            Apply
          </button>
          <label className="text-xs text-slate-600 flex flex-col gap-1 ml-auto">
            Sort by
            <select
              className={inputClass}
              value={sortKey}
              onChange={(event) => {
                setPage(1);
                setSortKey(event.target.value);
              }}
            >
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-600 flex flex-col gap-1">
            Rows per page
            <select
              className={inputClass}
              value={limit}
              onChange={(event) => {
                setPage(1);
                setLimit(Number(event.target.value));
              }}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </form>

        {snapshot && (
          <p className="px-5 pt-2 text-xs text-amber-700">
            Current snapshot — these are the numbers right now, so the date filter doesn&apos;t apply.
          </p>
        )}
        {notice && <p className="px-5 pt-2 text-xs text-amber-700">{notice}</p>}
        {error && <p className="px-5 pt-2 text-sm text-red-600">{error}</p>}

        <div className="overflow-auto px-5 py-3 flex-1">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Customer</th>
                {piiAllowed && <th className="py-2 pr-3">Email</th>}
                {piiAllowed && <th className="py-2 pr-3">Phone</th>}
                {metric === "referralSignups" && <th className="py-2 pr-3">Referred by</th>}
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3 text-right">Points</th>
                <th className="py-2 pr-3">Note</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 align-top">
                  <td className="py-2 pr-3 whitespace-nowrap text-slate-600">{formatDate(row.date)}</td>
                  <td className="py-2 pr-3 text-slate-800">{row.customer?.name || "—"}</td>
                  {piiAllowed && <td className="py-2 pr-3 text-slate-600">{row.customer?.email || "—"}</td>}
                  {piiAllowed && <td className="py-2 pr-3 text-slate-600">{row.customer?.mobile || "—"}</td>}
                  {metric === "referralSignups" && <td className="py-2 pr-3 text-slate-600">{row.referrer?.name || "—"}</td>}
                  <td className="py-2 pr-3 font-mono text-xs text-slate-500 break-all">{row.order?.id || "—"}</td>
                  <td className="py-2 pr-3 text-right font-semibold text-slate-800">{showPoints(row.points)}</td>
                  <td className="py-2 pr-3 text-xs text-slate-500">{row.description || row.type}</td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    No records for these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 text-sm text-slate-600">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="border border-slate-300 rounded-lg px-3 py-1.5 disabled:opacity-50"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="border border-slate-300 rounded-lg px-3 py-1.5 disabled:opacity-50"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default LoyaltyDetailModal;

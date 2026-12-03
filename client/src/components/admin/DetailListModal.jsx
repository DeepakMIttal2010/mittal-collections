import { useEffect, useState } from "react";
import Papa from "papaparse";

// Shared detail list for a Reports summary tile (SC-2; SC-1's Loyalty list
// moves onto it in SC-3). The page supplies how to load a page of rows and
// which columns to show; this handles the rest the same way everywhere:
// From/To (IST days), search, extra filters, sort, 25/50/100 rows per page,
// Previous/Next and an Export CSV of every filtered row (the server caps
// it and says so via `truncated`).
//
// Props:
//   title, initialRange { startDate, endDate }
//   load({ ...range, search, filters, page, limit, sort, order, exportAll }) -> server body
//   columns(result) -> [{ key, header, render(row), csv(row), align }]
//   filters: [{ key, label, options: [{ value, label }] }]
//   sortOptions: [{ value: "field:asc|desc", label }]
//   summary(result) -> node shown under the title
//   note: node shown above the table
//   initialFilters: filter values to start with (e.g. a chosen status)
//   snapshot: a "right now" list -- From/To are disabled
//   searchable: false hides the Search box (lists with nothing to search, SC-3b)
//   csvName: file name stem

const PAGE_SIZES = [25, 50, 100];

// "1 record", "2 records" (SC-3a singular fix).
export const countLabel = (n, word) => `${Number(n || 0).toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

const inputClass = "border border-slate-300 rounded-lg px-2 py-1.5 text-sm disabled:bg-slate-100 disabled:text-slate-400";

function DetailListModal({
  title,
  initialRange,
  load,
  columns,
  filters = [],
  initialFilters = {},
  snapshot = false,
  searchable = true,
  sortOptions,
  summary,
  note,
  csvName,
  onClose,
}) {
  const emptyFilters = Object.fromEntries(filters.map((f) => [f.key, initialFilters[f.key] || ""]));
  const [draft, setDraft] = useState({ ...initialRange, search: "" });
  const [applied, setApplied] = useState({ ...initialRange, search: "" });
  const [filterValues, setFilterValues] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [sortKey, setSortKey] = useState(sortOptions[0].value);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");

  const [sort, order] = sortKey.split(":");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load({ ...applied, filters: filterValues, page, limit, sort, order }).then((data) => {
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
    // `load` is stable per tile; re-running on its identity would refetch on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, filterValues, page, limit, sort, order]);

  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));

  const apply = (event) => {
    event.preventDefault();
    setPage(1);
    setApplied({ ...draft });
  };

  const cols = result ? columns(result) : columns({});

  const exportCsv = async () => {
    setExporting(true);
    setNotice("");
    const data = await load({ ...applied, filters: filterValues, limit, sort, order, exportAll: true });
    setExporting(false);
    if (!data.success) {
      setNotice(data.message || "Export failed");
      return;
    }
    const exportCols = columns(data);
    const csv = Papa.unparse(
      data.rows.map((row) => Object.fromEntries(exportCols.map((c) => [c.header, c.csv ? c.csv(row) : ""]))),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${csvName}-${applied.startDate}-to-${applied.endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    if (data.truncated) {
      setNotice(
        `Only the first ${data.rows.length.toLocaleString("en-IN")} of ${data.total.toLocaleString("en-IN")} records were exported. Narrow the dates to export the rest.`,
      );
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
        className="bg-white rounded-xl shadow-xl w-full max-w-6xl max-h-[90vh] flex flex-col"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="font-bold text-slate-900">{title}</h3>
            {result && <div className="text-xs text-slate-500">{summary(result)}</div>}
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
          {searchable && (
            <label className="text-xs text-slate-600 flex flex-col gap-1">
              Search
              <input
                type="search"
                className={inputClass}
                placeholder={result?.piiAllowed ? "Order ID, name, email or phone" : "Order ID or customer name"}
                value={draft.search}
                onChange={set("search")}
              />
            </label>
          )}
          <button type="submit" className="bg-blue-900 text-white text-sm font-semibold rounded-lg px-3 py-1.5">
            Apply
          </button>
          {filters.map((filter) => (
            <label key={filter.key} className="text-xs text-slate-600 flex flex-col gap-1">
              {filter.label}
              <select
                className={inputClass}
                value={filterValues[filter.key]}
                onChange={(event) => {
                  setPage(1);
                  setFilterValues((current) => ({ ...current, [filter.key]: event.target.value }));
                }}
              >
                {filter.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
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
              {sortOptions.map((option) => (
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

        {note && <p className="px-5 pt-2 text-xs text-amber-700">{note}</p>}
        {notice && <p className="px-5 pt-2 text-xs text-amber-700">{notice}</p>}
        {error && <p className="px-5 pt-2 text-sm text-red-600">{error}</p>}

        <div className="overflow-auto px-5 py-3 flex-1">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                {cols.map((col) => (
                  <th key={col.key} className={`py-2 pr-3 ${col.align === "right" ? "text-right" : ""}`}>
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 align-top">
                  {cols.map((col) => (
                    <td key={col.key} className={`py-2 pr-3 ${col.align === "right" ? "text-right font-semibold text-slate-800" : "text-slate-700"}`}>
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={cols.length} className="py-6 text-center text-slate-500">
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
            {result ? ` · ${countLabel(result.total, "record")}` : ""}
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

export default DetailListModal;

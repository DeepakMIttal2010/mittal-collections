import { getTrafficDetails } from "../../services/adminService";
import { countLabel } from "./DetailListModal";

// SC-3b: what the shared DetailListModal shows for the traffic sections.
// Privacy (owner decision B): a visit row is only time, page, device and
// location -- no visitor ID or customer details, on screen or in the
// export; visitor counts come from the server. Search rows are only query,
// time and result count.

const NONE = "(none)";

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })
    : "—";

const show = (value) => (value === null || value === undefined || value === "" ? "—" : value);

const SORTS = [
  { value: "date:desc", label: "Newest first" },
  { value: "date:asc", label: "Oldest first" },
];

const visitColumns = () => [
  { key: "date", header: "Time", render: (row) => formatDate(row.date), csv: (row) => (row.date ? new Date(row.date).toISOString() : "") },
  {
    key: "path",
    header: "Page",
    render: (row) => <span className="font-mono text-xs text-slate-600 break-all">{row.path}</span>,
    csv: (row) => row.path,
  },
  { key: "device", header: "Device", render: (row) => show(row.device), csv: (row) => row.device || "" },
  { key: "city", header: "City", render: (row) => show(row.city), csv: (row) => row.city || "" },
  { key: "region", header: "Region", render: (row) => show(row.region), csv: (row) => row.region || "" },
  { key: "country", header: "Country", render: (row) => show(row.country), csv: (row) => row.country || "" },
];

const searchColumns = () => [
  { key: "date", header: "Time", render: (row) => formatDate(row.date), csv: (row) => (row.date ? new Date(row.date).toISOString() : "") },
  { key: "query", header: "Query", render: (row) => row.query, csv: (row) => row.query },
  { key: "results", header: "Results", align: "right", render: (row) => row.resultCount, csv: (row) => row.resultCount },
];

const searchesLabel = (n) => `${Number(n || 0).toLocaleString("en-IN")} ${n === 1 ? "search" : "searches"}`;

// kind "visits": options { filters: { step | path | device | country, region, city }, title }
// kind "searches": options { query, zero, title }
export const trafficDetailProps = (kind, options = {}) => {
  if (kind === "searches") {
    const filters = { query: options.query, ...(options.zero ? { zero: "1" } : {}) };
    return {
      title: options.title,
      load: (query) => getTrafficDetails({ metric: "searches", ...query, filters }),
      columns: searchColumns,
      searchable: false,
      sortOptions: SORTS,
      csvName: options.zero ? "zero-result-searches" : "searches",
      summary: (result) => searchesLabel(result.totals?.searches ?? result.total),
      note: "From this site's own search box: each time the query was searched and how many results it showed.",
    };
  }
  return {
    title: options.title,
    // traffic: the Reports page switch ("all" | "human") when the list was opened.
    load: (query) => getTrafficDetails({ metric: "visits", ...query, filters: options.filters || {}, traffic: options.traffic }),
    columns: visitColumns,
    searchable: false,
    sortOptions: SORTS,
    csvName: "visits",
    summary: (result) => `${countLabel(result.totals?.visitors ?? 0, "visitor")} · ${countLabel(result.totals?.visits ?? result.total, "visit")}`,
    note: "From this site's own visit tracking. Visitors are counted without identifying anyone — no visitor IDs or customer details are shown or exported.",
  };
};

export const TRAFFIC_NONE = NONE;

import { getLoyaltyDetails } from "../../services/adminService";
import { countLabel } from "./DetailListModal";

// SC-3a (D4): the Loyalty & Referral tile lists now use the shared
// DetailListModal. Same server API and rules as SC-1: "now" tiles are
// snapshots (dates disabled, D4); email/phone columns only when the server
// returns them (piiAllowed, D3); export = every filtered row, capped by the
// server (D2).

const SNAPSHOTS = new Set(["pendingNow", "owedNow"]);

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

const columnsFor = (metric) => (result) => [
  { key: "date", header: "Date", render: (row) => formatDate(row.date), csv: (row) => (row.date ? new Date(row.date).toISOString() : "") },
  { key: "customer", header: "Customer", render: (row) => row.customer?.name || "—", csv: (row) => row.customer?.name || "" },
  ...(result.piiAllowed
    ? [
        { key: "email", header: "Email", render: (row) => row.customer?.email || "—", csv: (row) => row.customer?.email || "" },
        { key: "phone", header: "Phone", render: (row) => row.customer?.mobile || "—", csv: (row) => row.customer?.mobile || "" },
      ]
    : []),
  ...(metric === "referralSignups"
    ? [{ key: "referrer", header: "Referred by", render: (row) => row.referrer?.name || "—", csv: (row) => row.referrer?.name || "" }]
    : []),
  {
    key: "order",
    header: "Order",
    render: (row) => <span className="font-mono text-xs text-slate-500 break-all">{row.order?.id || "—"}</span>,
    csv: (row) => row.order?.id || "",
  },
  { key: "points", header: "Points", align: "right", render: (row) => showPoints(row.points), csv: (row) => row.points ?? "" },
  { key: "type", header: "Type", render: (row) => row.type || "", csv: (row) => row.type || "" },
  {
    key: "note",
    header: "Note",
    render: (row) => <span className="text-xs text-slate-500">{row.description || row.type}</span>,
    csv: (row) => row.description || "",
  },
];

export const loyaltyDetailProps = (metric, title) => {
  const snapshot = SNAPSHOTS.has(metric);
  return {
    title,
    snapshot,
    load: (query) => getLoyaltyDetails({ metric, ...query }),
    columns: columnsFor(metric),
    sortOptions: SORTS,
    csvName: `loyalty-${metric}`,
    summary: (result) =>
      `${countLabel(result.total, "record")}${
        result.totalPoints !== null && result.totalPoints !== undefined
          ? ` · ${result.totalPoints.toLocaleString("en-IN")} points`
          : ""
      }`,
    note: snapshot ? "Current snapshot — these are the numbers right now, so the date filter doesn't apply." : undefined,
  };
};

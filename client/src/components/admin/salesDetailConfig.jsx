import { Link } from "react-router-dom";

import { getSalesDetails } from "../../services/adminService";

// SC-2: what the shared DetailListModal shows for the Revenue, Orders and
// Avg. Order Value tiles. Email/phone columns appear only when the server
// returns them (piiAllowed); order IDs link to the Orders page only when the
// server says the viewer has the Orders permission (orderLinks).

const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })
    : "—";

const KIND_LABELS = { online: "Online", pos: "POS", refund: "Refund" };

const orderCell = (result) => (row) => {
  const id = row.orderId || row.saleId;
  if (!id) return "—";
  if (row.orderId && result.orderLinks) {
    return (
      <Link to={`/admin/orders?highlight=${row.orderId}`} className="font-mono text-xs text-blue-700 underline break-all">
        {row.orderId}
      </Link>
    );
  }
  return <span className="font-mono text-xs text-slate-500 break-all">{id}</span>;
};

const contactColumns = (result) =>
  result.piiAllowed
    ? [
        { key: "email", header: "Email", render: (row) => row.customer?.email || "—", csv: (row) => row.customer?.email || "" },
        { key: "phone", header: "Phone", render: (row) => row.customer?.mobile || "—", csv: (row) => row.customer?.mobile || "" },
      ]
    : [];

const revenueColumns = (result) => [
  { key: "date", header: "Date", render: (row) => formatDate(row.date), csv: (row) => (row.date ? new Date(row.date).toISOString() : "") },
  { key: "kind", header: "Type", render: (row) => KIND_LABELS[row.kind] || row.kind, csv: (row) => KIND_LABELS[row.kind] || row.kind },
  { key: "ref", header: "Order / Sale", render: orderCell(result), csv: (row) => row.orderId || row.saleId || "" },
  { key: "customer", header: "Customer", render: (row) => row.customer?.name || "—", csv: (row) => row.customer?.name || "" },
  ...contactColumns(result),
  { key: "sales", header: "Sales", align: "right", render: (row) => money(row.sales), csv: (row) => row.sales },
  { key: "delivery", header: "Delivery/COD", align: "right", render: (row) => money(row.delivery), csv: (row) => row.delivery },
  { key: "discount", header: "Discount", align: "right", render: (row) => money(row.discount), csv: (row) => row.discount },
  { key: "net", header: "Net", align: "right", render: (row) => money(row.net), csv: (row) => row.net },
];

const orderColumns = (result) => [
  { key: "ref", header: "Order", render: orderCell(result), csv: (row) => row.orderId },
  { key: "date", header: "Placed", render: (row) => formatDate(row.date), csv: (row) => (row.date ? new Date(row.date).toISOString() : "") },
  { key: "customer", header: "Customer", render: (row) => row.customer?.name || "—", csv: (row) => row.customer?.name || "" },
  ...contactColumns(result),
  {
    key: "status",
    header: "Status",
    render: (row) => `${row.status}${row.isActive === false ? " (deleted)" : ""}`,
    csv: (row) => `${row.status}${row.isActive === false ? " (deleted)" : ""}`,
  },
  { key: "payment", header: "Payment", render: (row) => `${row.paymentMethod}${row.isPaid ? " · paid" : ""}`, csv: (row) => row.paymentMethod },
  { key: "total", header: "Total", align: "right", render: (row) => money(row.total), csv: (row) => row.total },
];

const SORTS = [
  { value: "date:desc", label: "Newest first" },
  { value: "date:asc", label: "Oldest first" },
  { value: "amount:desc", label: "Highest amount" },
  { value: "amount:asc", label: "Lowest amount" },
];

const TYPE_FILTER = {
  key: "type",
  label: "Type",
  options: [
    { value: "", label: "All types" },
    { value: "online", label: "Online" },
    { value: "pos", label: "POS" },
    { value: "refund", label: "Refund" },
  ],
};

const STATUS_FILTER = {
  key: "status",
  label: "Status",
  options: [
    { value: "", label: "All statuses" },
    ...["Pending", "Processing", "Shipped", "Delivered", "Cancelled"].map((s) => ({ value: s, label: s })),
  ],
};

const loader = (metric) => (query) => getSalesDetails({ metric, ...query });

export const salesDetailProps = (kind) => {
  if (kind === "orders") {
    return {
      title: "Orders placed",
      load: loader("orders"),
      columns: orderColumns,
      filters: [STATUS_FILTER],
      sortOptions: SORTS,
      csvName: "orders-placed",
      summary: (result) => `${(result.totals?.count ?? result.total).toLocaleString("en-IN")} orders placed`,
      note:
        "Orders placed in this range, in any status (including cancelled and unpaid) — a different basis from Revenue, which counts an order when it ships.",
    };
  }
  const aov = kind === "aov";
  return {
    title: aov ? "Avg. Order Value" : "Revenue",
    load: loader("revenue"),
    columns: revenueColumns,
    filters: [TYPE_FILTER],
    sortOptions: SORTS,
    csvName: "revenue-lines",
    summary: (result) =>
      aov
        ? `${money(result.totals?.net)} ÷ ${result.totals?.salesCount ?? 0} sales = ${money(result.totals?.aov)} (refunds are not sales)`
        : `${result.total.toLocaleString("en-IN")} lines · Net ${money(result.totals?.net)}`,
    note: "Online orders count on their ship date, POS sales on their sale date and refunds (negative) on their refund date — the same rules as the Revenue tile.",
  };
};

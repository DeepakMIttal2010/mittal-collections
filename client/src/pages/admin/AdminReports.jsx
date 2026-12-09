import { useEffect, useState } from "react";
import Papa from "papaparse";
import { toast } from "react-toastify";
import {
  FaRupeeSign,
  FaShoppingCart,
  FaChartLine,
  FaUsers,
  FaEye,
  FaUserFriends,
  FaUserPlus,
  FaUserCheck,
  FaArrowUp,
  FaArrowDown,
  FaDownload,
  FaExclamationTriangle,
  FaCoins,
  FaWallet,
  FaHourglassEnd,
  FaGift,
} from "react-icons/fa";

import {
  getReportsData,
  getGoogleReportsData,
  getProductEngagement,
  getProductWishlistUsers,
  getProductCartUsers,
  getProductViewUsers,
  getEngagementDetails,
  getAbandonedCartDetails,
  deleteAbandonedCart,
  getVisitLog,
} from "../../services/adminService";
import SitePathLink from "../../components/admin/SitePathLink";
import { loyaltyDetailProps } from "../../components/admin/loyaltyDetailConfig";
import DetailListModal from "../../components/admin/DetailListModal";
import { salesDetailProps } from "../../components/admin/salesDetailConfig";
import { trafficDetailProps, TRAFFIC_NONE } from "../../components/admin/trafficDetailConfig";
import {
  ABANDONED_SORT_OPTIONS,
  DEFAULT_ABANDONED_SORT,
  sortAbandonedCarts,
} from "../../utils/sortAbandonedCarts";
import { getCurrentAdminUser } from "../../services/authService";
import { hasCartWhatsapp, whatsappLinkForCart, outreachOffReason } from "../../utils/whatsappMessages";

const RANGE_OPTIONS = [7, 30, 90];

const STATUS_COLORS = {
  Pending: "#F59E0B",
  Processing: "#8B5CF6",
  Shipped: "#06B6D4",
  Delivered: "#22C55E",
  Cancelled: "#EF4444",
};

const formatCurrency = (value) =>
  `₹${Math.round(value).toLocaleString("en-IN")}`;

const formatNumber = (value) => Math.round(value).toLocaleString("en-IN");

const formatDay = (isoDate) => {
  const d = new Date(isoDate);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

function GrowthBadge({ percent }) {
  if (percent === null || percent === undefined) {
    return <span className="text-xs text-slate-400">vs previous period —</span>;
  }

  const isUp = percent >= 0;
  const Icon = isUp ? FaArrowUp : FaArrowDown;

  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold ${
        isUp ? "text-green-600" : "text-red-600"
      }`}
    >
      <Icon className="text-[10px]" />
      {Math.abs(percent).toFixed(1)}% vs previous period
    </span>
  );
}

function StatTile({ icon, label, value, growth, subtext, onClick }) {
  const Wrapper = onClick ? "button" : "div";

  return (
    <Wrapper
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`bg-white border border-slate-200 rounded-xl p-5 flex items-center gap-4 text-left w-full ${
        onClick ? "hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer" : ""
      }`}
    >
      <div className="w-11 h-11 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center text-lg shrink-0">
        {icon}
      </div>
      <div>
        <p className="text-2xl font-bold text-slate-800 leading-tight">
          {value}
        </p>
        <p className="text-sm text-slate-500">
          {label}
          {onClick && (
            <span className="text-blue-700 font-medium ml-1.5">
              · View Details
            </span>
          )}
        </p>
        {subtext && <p className="text-xs text-slate-400 mt-0.5">{subtext}</p>}
        {growth !== undefined && (
          <div className="mt-0.5">
            <GrowthBadge percent={growth} />
          </div>
        )}
      </div>
    </Wrapper>
  );
}

function BarTrendChart({ data, valueKey, formatValue, emptyText }) {
  if (data.length === 0) {
    return (
      <p className="text-sm text-slate-400 py-12 text-center">{emptyText}</p>
    );
  }

  const max = Math.max(...data.map((d) => d[valueKey]), 1);

  return (
    <div className="flex items-end gap-1.5 h-48">
      {data.map((d) => {
        const heightPct = Math.max((d[valueKey] / max) * 100, 3);
        return (
          <div
            key={d._id}
            className="group relative flex-1 flex flex-col items-center justify-end h-full"
          >
            <div className="absolute -top-9 hidden group-hover:flex flex-col items-center bg-slate-800 text-white text-xs rounded-md px-2 py-1 whitespace-nowrap z-10">
              <span className="font-semibold">
                {formatValue(d[valueKey])}
              </span>
              <span className="text-slate-300">{formatDay(d._id)}</span>
            </div>
            <div
              className="w-full rounded-t-sm bg-blue-600 group-hover:bg-blue-700 transition-colors"
              style={{ height: `${heightPct}%` }}
            />
            {data.length <= 14 && (
              <span className="text-[10px] text-slate-400 mt-1.5 whitespace-nowrap">
                {formatDay(d._id)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// onSelect (SC-3a): each status row opens the Orders placed list for it.
function OrdersByStatus({ data, onSelect }) {
  const total = data.reduce((sum, d) => sum + d.count, 0);

  if (total === 0) {
    return (
      <p className="text-sm text-slate-400 py-8 text-center">
        No orders yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {data.map((d) => {
        const pct = (d.count / total) * 100;
        const color = STATUS_COLORS[d._id] || "#94A3B8";
        const Row = onSelect ? "button" : "div";
        const rowProps = onSelect
          ? {
              type: "button",
              onClick: () => onSelect(d._id),
              className: "w-full text-left rounded-lg px-1 -mx-1 hover:bg-slate-50 cursor-pointer",
            }
          : {};
        return (
          <Row key={d._id} {...rowProps}>
            <div className="flex items-center justify-between text-sm mb-1">
              <span className="font-medium text-slate-700">{d._id}</span>
              <span className="text-slate-500">{d.count}</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{ width: `${pct}%`, backgroundColor: color }}
              />
            </div>
          </Row>
        );
      })}
    </div>
  );
}

// onSelect (SC-3b): each stage opens its list (step key; "orders" = the
// Orders placed list).
function ConversionFunnel({ funnel, onSelect }) {
  const stages = [
    { key: "visitors", label: "Website Visitors", value: funnel.visitors },
    { key: "product", label: "Viewed a Product", value: funnel.productViewers },
    { key: "cart", label: "Viewed Cart", value: funnel.cartViewers },
    { key: "checkout", label: "Reached Checkout", value: funnel.checkoutViewers },
    { key: "orders", label: "Placed an Order", value: funnel.ordersPlaced },
  ];

  const max = Math.max(stages[0].value, 1);

  if (funnel.visitors === 0) {
    return (
      <p className="text-sm text-slate-400 py-8 text-center">
        No visits recorded in this range yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {stages.map((stage, index) => {
        const widthPct = Math.max((stage.value / max) * 100, 2);
        const prevValue = index > 0 ? stages[index - 1].value : null;
        const dropOffPct =
          prevValue && prevValue > 0
            ? (((prevValue - stage.value) / prevValue) * 100).toFixed(0)
            : null;

        const Row = onSelect ? "button" : "div";
        const rowProps = onSelect
          ? {
              type: "button",
              onClick: () => onSelect(stage),
              className: "w-full text-left rounded-lg px-1 -mx-1 hover:bg-slate-50 cursor-pointer",
            }
          : {};
        return (
          <Row key={stage.label} {...rowProps}>
            <div className="flex items-center justify-between text-sm mb-1">
              <span className="font-medium text-slate-700">
                {stage.label}
              </span>
              <span className="text-slate-500">
                {stage.value.toLocaleString("en-IN")}
                {dropOffPct !== null && Number(dropOffPct) > 0 && (
                  <span className="text-red-500 ml-2 text-xs">
                    −{dropOffPct}%
                  </span>
                )}
              </span>
            </div>
            <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600"
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </Row>
        );
      })}

      <p className="text-xs text-slate-400 mt-1">
        Based on anonymous visitor tracking — visits aren&apos;t linked to
        accounts, so this approximates the journey rather than tracing
        individual customers.
      </p>
    </div>
  );
}

// linkLabel: the label is a storefront path (e.g. GA top pages) -> render
// it as a new-tab link to that page.
// onSelect (SC-3a): when given, each row is a button that opens its detail list.
function RankedBarList({ items, labelKey, valueKey, formatValue, emptyText, linkLabel = false, onSelect }) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-slate-400 py-8 text-center">{emptyText}</p>
    );
  }

  const max = Math.max(...items.map((i) => i[valueKey]), 1);

  return (
    <div className="flex flex-col gap-3">
      {items.map((item, index) => {
        // A row whose label is a link (SC-3b, Most Visited Pages) can't itself
        // be a button, so only its value opens the list there.
        const rowClickable = onSelect && !linkLabel;
        const Row = rowClickable ? "button" : "div";
        const rowProps = rowClickable
          ? {
              type: "button",
              onClick: () => onSelect(item),
              className: "w-full text-left rounded-lg px-1 -mx-1 hover:bg-slate-50 cursor-pointer",
            }
          : {};
        return (
        <Row key={item._id || index} {...rowProps}>
          <div className="flex items-center justify-between text-sm mb-1">
            {linkLabel ? (
              <SitePathLink path={item[labelKey]} className="font-medium truncate pr-2" />
            ) : (
              <span className="font-medium text-slate-700 truncate pr-2">
                {item[labelKey] ?? "Not recorded"}
              </span>
            )}
            {onSelect && linkLabel ? (
              <button
                type="button"
                onClick={() => onSelect(item)}
                className="text-blue-700 hover:underline shrink-0"
              >
                {formatValue(item[valueKey], item)}
              </button>
            ) : (
              <span className="text-slate-500 shrink-0">
                {formatValue(item[valueKey], item)}
              </span>
            )}
          </div>
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-blue-600"
              style={{ width: `${(item[valueKey] / max) * 100}%` }}
            />
          </div>
        </Row>
        );
      })}
    </div>
  );
}

// Views/wishlist/cart are all-time and current-state respectively, not
// scoped to the page's date-range picker — see the loadEngagement effect
// in AdminReports. Sorted by views (already sorted server-side); a search
// box lets the admin jump straight to one product instead of scrolling a
// full catalog.
// Wishlist has a precise per-item add date; a cart snapshot only tracks one
// updatedAt for the whole cart, not per line item (see
// getProductCartUsers), so that one is "last synced" not "added on"; a
// product view is grouped per visitorId (see getProductViewUsers), guest
// or logged-in, so this one is "last viewed" per visitor.
const USER_MODAL_CONFIG = {
  wishlist: {
    title: "Wishlisted by",
    dateLabel: "Added on",
    dateKey: "addedAt",
    fetch: getProductWishlistUsers,
  },
  cart: {
    title: "Currently in cart of",
    dateLabel: "Last synced",
    dateKey: "lastSyncedAt",
    fetch: getProductCartUsers,
  },
  views: {
    title: "Viewed by (all)",
    dateLabel: "Last viewed",
    dateKey: "lastViewedAt",
    fetch: getProductViewUsers,
  },
};

// Drill-down for the "Cart Abandonment" stat — every currently-abandoned
// cart (same 3-hour cutoff, live-snapshot nature as the stat itself),
// what's in it, and whether a reminder's already gone out.
function AbandonedCartsModal({ onClose }) {
  const [carts, setCarts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState(null);
  // The server sends oldest first; the popup opens on the latest and the
  // choice is not remembered (owner decision 2026-12-07).
  const [sortMode, setSortMode] = useState(DEFAULT_ABANDONED_SORT);
  const sortedCarts = sortAbandonedCarts(carts, sortMode);
  // The WhatsApp link is for the Full Admin only (the server sends the number
  // to no one else). It only opens WhatsApp with a ready message.
  const adminUser = getCurrentAdminUser();
  const isFullAdmin = adminUser?.role === "admin" && !adminUser?.adminRole;

  useEffect(() => {
    const load = async () => {
      setLoading(true);

      const response = await getAbandonedCartDetails();

      if (response.success) setCarts(response.carts);

      setLoading(false);
    };

    load();
  }, []);

  const handleDelete = async (cart) => {
    if (
      !window.confirm(
        `Remove this abandoned-cart entry (${cart.name}, ${formatCurrency(cart.value)})? This only clears the tracking record, not a real customer's cart.`,
      )
    )
      return;

    setDeletingId(cart._id);
    const response = await deleteAbandonedCart(cart._id);
    setDeletingId(null);

    if (response.success) {
      setCarts((prev) => prev.filter((c) => c._id !== cart._id));
    } else {
      toast.error(response.message || "Unable to delete this entry.");
    }
  };

  const exportCartsCSV = () => {
    const csv = Papa.unparse(
      sortedCarts.map((c) => ({
        Name: c.name || "",
        Mobile: c.mobile || "",
        Email: c.email || "",
        Items: c.items.map((i) => `${i.name} x${i.quantity}`).join("; "),
        "Value (₹)": c.value,
        "Abandoned Since": c.abandonedSince
          ? new Date(c.abandonedSince).toLocaleString("en-IN")
          : "",
        "Reminder Sent": c.reminderSent ? "Yes" : "No",
      })),
    );

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "abandoned-carts.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-testid="abandoned-carts-modal"
        className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[80vh] overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <h3 className="font-bold text-slate-900">Abandoned Carts</h3>
          <div className="flex items-center gap-2 shrink-0 ml-3">
            {carts.length > 0 && (
              <div className="flex items-center gap-1">
                <label htmlFor="abandoned-carts-sort" className="text-xs text-slate-500 whitespace-nowrap">
                  Sort by
                </label>
                <select
                  id="abandoned-carts-sort"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value)}
                  className="border border-slate-300 rounded-md px-1.5 py-1 text-xs text-slate-700 bg-white"
                >
                  {ABANDONED_SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {carts.length > 0 && (
              <button
                type="button"
                onClick={exportCartsCSV}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                Export CSV
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto">
          {loading ? (
            <p className="text-sm text-slate-400 text-center py-8">Loading...</p>
          ) : carts.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-8">
              No abandoned carts right now.
            </p>
          ) : (
            <div className="space-y-3">
              {sortedCarts.map((cart) => (
                <div
                  key={cart._id}
                  data-testid="abandoned-cart"
                  data-cart-id={cart._id}
                  className="border border-slate-200 rounded-lg p-3"
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">
                        {cart.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {[cart.mobile, cart.email].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-slate-800">
                        {formatCurrency(cart.value)}
                      </p>
                      {cart.reminderSent && (
                        <span className="text-[10px] font-semibold text-green-700 bg-green-100 px-1.5 py-0.5 rounded-full">
                          Reminder sent
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">
                    {cart.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")}
                  </p>
                  <div className="flex items-center justify-between mt-1">
                    <p className="text-[11px] text-slate-400">
                      Abandoned since{" "}
                      {new Date(cart.abandonedSince).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                    <div className="flex items-center gap-3 shrink-0 ml-2">
                      {isFullAdmin &&
                        (hasCartWhatsapp(cart) ? (
                          <a
                            href={whatsappLinkForCart(cart)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            WhatsApp
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled
                            title={outreachOffReason("cart", cart)}
                            className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-400 cursor-not-allowed"
                          >
                            WhatsApp
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={() => handleDelete(cart)}
                        disabled={deletingId === cart._id}
                        className="text-[11px] font-medium text-red-600 hover:underline disabled:opacity-50 disabled:no-underline"
                      >
                        {deletingId === cart._id ? "Removing..." : "Remove"}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const VISIT_LOG_TITLES = {
  all: "Website Visits",
  unique: "Unique Visitors",
  new: "New Visitors",
  returning: "Returning Visitors",
};

// Backs every visitor stat tile's "View Details" — the raw PageVisit
// rows behind whichever number was clicked, so an admin can actually
// verify it instead of trusting the aggregate (round-tripped through
// getVisitLog's `view` param, which classifies new/returning/unique
// identically to how the tile's own number was computed).
// Traffic quality switch (owner decision 2026-12-03). The rule itself lives
// in server/utils/trafficQuality.js; this is only its wording.
const LIKELY_AUTOMATED_RULE =
  "Likely automated: a visit from outside India, on a desktop browser, with no city recorded. Suspected, not proven.";
const TRAFFIC_OPTIONS = [
  { value: "all", label: "All traffic", title: "Every recorded visit" },
  { value: "human", label: "Exclude likely automated", title: LIKELY_AUTOMATED_RULE },
];

// The other side of the switch under a visits/visitors tile.
const trafficNote = (quality, kind) => {
  if (!quality) return null;
  if (quality.mode === "human") {
    const n = kind === "Visits" ? quality.allVisits : quality.allVisitors;
    return `${formatNumber(n)} including likely automated`;
  }
  const n = kind === "Visits" ? quality.humanVisits : quality.humanVisitors;
  return `${formatNumber(n)} excluding likely automated`;
};

function VisitLogModal({ view, days, customRange, traffic, onClose }) {
  const [visits, setVisits] = useState([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [qInput, setQInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [exportingVisits, setExportingVisits] = useState(false);
  const limit = 25;

  useEffect(() => {
    const load = async () => {
      setLoading(true);

      const response = await getVisitLog({
        view,
        page,
        limit,
        q,
        traffic,
        ...(customRange
          ? { startDate: customRange.startDate, endDate: customRange.endDate }
          : { days }),
      });

      if (response.success) {
        setVisits(response.visits);
        setTotal(response.total);
        setPages(response.pages);
      }

      setLoading(false);
    };

    load();
  }, [view, page, q, days, customRange, traffic]);

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    setQ(qInput.trim());
  };

  const exportVisitsCSV = async () => {
    // `visits` is only the current page (25 rows) — exporting that
    // directly silently produced a CSV missing every other page's rows,
    // with nothing in the filename or content to warn the admin it was
    // partial. Fetches every row matching the date range instead, same
    // "full fresh fetch for export" pattern the other CSV export button
    // in this file already uses. Deliberately ignores the on-screen
    // search box (`q`) and `total` (which reflects whatever search is
    // currently active) — Export CSV always means the complete dataset
    // for this view/range, not just whatever's currently filtered/typed
    // into the search box. A fixed large limit avoids a second
    // round-trip just to learn the true unfiltered count first.
    setExportingVisits(true);

    const response = await getVisitLog({
      view,
      page: 1,
      limit: 100000,
      traffic,
      ...(customRange
        ? { startDate: customRange.startDate, endDate: customRange.endDate }
        : { days }),
    });

    setExportingVisits(false);

    if (!response.success) return;

    const csv = Papa.unparse(
      response.visits.map((v) => ({
        "Visitor ID": v.visitorId,
        Path: v.path,
        Device: v.device || "",
        Country: v.country || "",
        City: v.city || "",
        "Visited At": v.createdAt
          ? new Date(v.createdAt).toLocaleString("en-IN")
          : "",
      })),
    );

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${view}-visitors.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900">
              {VISIT_LOG_TITLES[view]}
            </h3>
            <p className="text-xs text-slate-500">
              {formatNumber(total)} {view === "unique" || view === "new" || view === "returning" ? "visitor" : "visit"}
              {total === 1 ? "" : "s"} — every row here is a real recorded
              page view (admin/staff browsing is excluded)
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-3">
            {visits.length > 0 && (
              <button
                type="button"
                onClick={exportVisitsCSV}
                disabled={exportingVisits}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap disabled:opacity-50 disabled:no-underline"
              >
                {exportingVisits ? "Preparing..." : "Export CSV"}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
            >
              ✕
            </button>
          </div>
        </div>

        <form onSubmit={handleSearch} className="px-5 pt-3 shrink-0 flex gap-2">
          <input
            type="text"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="Search by page path or visitor ID..."
            className="flex-1 text-sm border border-slate-300 rounded-lg px-3 py-1.5 outline-none focus:border-blue-400"
          />
          <button
            type="submit"
            className="text-sm font-medium text-white bg-slate-800 hover:bg-slate-900 rounded-lg px-3 py-1.5"
          >
            Search
          </button>
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setQInput("");
                setPage(1);
              }}
              className="text-sm text-slate-500 hover:underline"
            >
              Clear
            </button>
          )}
        </form>

        <div className="p-5 overflow-y-auto">
          {loading ? (
            <p className="text-sm text-slate-400 text-center py-8">Loading...</p>
          ) : visits.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-8">
              No visits match this.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-2 font-medium">Page</th>
                  <th className="py-2 px-2 font-medium">Device</th>
                  <th className="py-2 px-2 font-medium">Location</th>
                  <th className="py-2 px-2 font-medium">Visitor</th>
                  <th className="py-2 pl-2 font-medium">
                    {view === "unique" ? "Last Seen" : "Visited At"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visits.map((v, i) => (
                  <tr key={i} className="border-b border-slate-100 last:border-b-0">
                    <td className="py-2 pr-2 text-slate-700 truncate max-w-[160px]" title={v.path}>
                      <SitePathLink path={v.path} />
                    </td>
                    <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                      {v.device || "—"}
                    </td>
                    <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                      {[v.city, v.country].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td
                      className="py-2 px-2 text-slate-400 font-mono text-xs whitespace-nowrap"
                      title={v.visitorId}
                    >
                      {v.visitorId.slice(0, 8)}
                    </td>
                    <td className="py-2 pl-2 text-slate-600 whitespace-nowrap">
                      {v.createdAt
                        ? new Date(v.createdAt).toLocaleString("en-IN", {
                            day: "numeric",
                            month: "short",
                            hour: "numeric",
                            minute: "2-digit",
                          })
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {pages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 shrink-0 text-sm">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="text-blue-700 hover:underline disabled:text-slate-300 disabled:no-underline"
            >
              ← Previous
            </button>
            <span className="text-slate-500">
              Page {page} of {pages}
            </span>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
              className="text-blue-700 hover:underline disabled:text-slate-300 disabled:no-underline"
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ProductUsersModal({ productId, productName, type, dateRange, onClose }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const { title, dateLabel, dateKey, fetch: fetchUsers } = USER_MODAL_CONFIG[type];

  useEffect(() => {
    const load = async () => {
      setLoading(true);

      // dateRange only ever applies to the "views" type — the other
      // fetchers just ignore the extra args, they're always current-state.
      const response = await fetchUsers(
        productId,
        dateRange?.startDate,
        dateRange?.endDate,
      );

      if (response.success) setUsers(response.users);

      setLoading(false);
    };

    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, type, dateRange]);

  const exportUsersCSV = () => {
    const csv = Papa.unparse(
      users.map((u) => ({
        Name: u.name || "",
        Mobile: u.mobile || "",
        Email: u.email || "",
        [dateLabel]: u[dateKey]
          ? new Date(u[dateKey]).toLocaleString("en-IN")
          : "",
      })),
    );

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${productName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${type}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[80vh] overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900">{title}</h3>
            <p className="text-xs text-slate-500 truncate">{productName}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-3">
            {users.length > 0 && (
              <button
                type="button"
                onClick={exportUsersCSV}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                Export CSV
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto">
          {loading ? (
            <p className="text-sm text-slate-400 text-center py-8">Loading...</p>
          ) : users.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-8">
              No one right now.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-2 font-medium">Name</th>
                  <th className="py-2 px-2 font-medium">Mobile</th>
                  <th className="py-2 px-2 font-medium">Email</th>
                  <th className="py-2 pl-2 font-medium">{dateLabel}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u, i) => (
                  <tr key={i} className="border-b border-slate-100 last:border-b-0">
                    <td className="py-2 pr-2 text-slate-700 whitespace-nowrap">
                      {u.name || "—"}
                    </td>
                    <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                      {u.mobile || "—"}
                    </td>
                    <td className="py-2 px-2 text-slate-600 truncate max-w-[140px]">
                      {u.email || "—"}
                    </td>
                    <td className="py-2 pl-2 text-slate-600 whitespace-nowrap">
                      {u[dateKey]
                        ? new Date(u[dateKey]).toLocaleString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

const ENGAGEMENT_SORT_KEYS = {
  name: (item) => item.name.toLowerCase(),
  views: (item) => item.views,
  wishlistCount: (item) => item.wishlistCount,
  cartCount: (item) => item.cartCount,
};

function SortHeader({ label, sortKey, activeKey, dir, onSort, align = "right" }) {
  const isActive = sortKey === activeKey;

  return (
    <th
      className={`py-2 px-2 font-medium select-none cursor-pointer hover:text-slate-700 ${
        align === "right" ? "text-right" : "text-left"
      }`}
      onClick={() => onSort(sortKey)}
    >
      {label}
      <span className={`inline-block w-3 ${isActive ? "text-slate-700" : "text-slate-300"}`}>
        {isActive ? (dir === "asc" ? "▲" : "▼") : "▼"}
      </span>
    </th>
  );
}

function ProductEngagementTable({ items, loading, onSelectUsers }) {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState("views");
  const [sortDir, setSortDir] = useState("desc");

  const handleSort = (key) => {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const filtered = query.trim()
    ? items.filter((item) =>
        item.name.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : items;

  const getSortValue = ENGAGEMENT_SORT_KEYS[sortKey] || ENGAGEMENT_SORT_KEYS.views;
  const sorted = [...filtered].sort((a, b) => {
    const av = getSortValue(a);
    const bv = getSortValue(b);
    const cmp = av < bv ? -1 : av > bv ? 1 : 0;
    return sortDir === "asc" ? cmp : -cmp;
  });

  return (
    <div>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search a product..."
        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
      />

      {loading ? (
        <p className="text-sm text-slate-400 py-8 text-center">Loading...</p>
      ) : sorted.length === 0 ? (
        <p className="text-sm text-slate-400 py-8 text-center">
          {items.length === 0 ? "No product activity recorded yet." : "No matching product."}
        </p>
      ) : (
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <SortHeader
                  label="Product"
                  sortKey="name"
                  activeKey={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                  align="left"
                />
                <SortHeader
                  label="Views"
                  sortKey="views"
                  activeKey={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                />
                <SortHeader
                  label="Wishlisted"
                  sortKey="wishlistCount"
                  activeKey={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                />
                <SortHeader
                  label="In Cart"
                  sortKey="cartCount"
                  activeKey={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                />
              </tr>
            </thead>
            <tbody>
              {sorted.map((item) => (
                <tr
                  key={item.productId}
                  className="border-b border-slate-100 last:border-b-0"
                >
                  <td className="py-2 pr-2 text-slate-700 truncate max-w-xs">
                    {item.name}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-600">
                    {item.views > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSelectUsers(item.productId, item.name, "views")
                        }
                        className="text-blue-700 hover:underline"
                      >
                        {formatNumber(item.views)}
                      </button>
                    ) : (
                      "0"
                    )}
                    {item.uniqueViewers > 0 && (
                      <span className="text-slate-400">
                        {" "}
                        ({formatNumber(item.uniqueViewers)} people)
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right">
                    {item.wishlistCount > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSelectUsers(item.productId, item.name, "wishlist")
                        }
                        className="text-blue-700 hover:underline"
                      >
                        {formatNumber(item.wishlistCount)}
                      </button>
                    ) : (
                      <span className="text-slate-600">0</span>
                    )}
                  </td>
                  <td className="py-2 pl-2 text-right">
                    {item.cartCount > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSelectUsers(item.productId, item.name, "cart")
                        }
                        className="text-blue-700 hover:underline"
                      >
                        {formatNumber(item.cartCount)}
                      </button>
                    ) : (
                      <span className="text-slate-600">0</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// The store's calendar day, in IST — not the browser's/server's UTC day.
// toISOString() is always UTC, so between 00:00-05:29 IST every date
// picker's "today" would otherwise silently mean the previous day.
// Shifting the timestamp by IST's fixed +5:30 offset before slicing off
// the UTC date string gives the IST calendar date without needing a
// timezone library (India has no DST, so this fixed offset is exact).
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const istDateString = (date = new Date()) =>
  new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
const todayISO = () => istDateString();

function AdminReports() {
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);
  const [customRange, setCustomRange] = useState(null); // { startDate, endDate } | null
  // "all" or "human": leave likely-automated visits out of the visit-based
  // numbers and the lists behind them (server/utils/trafficQuality.js).
  // The page opens on "human" (owner decision 2026-12-07); "All traffic" is one
  // click away and the choice is not remembered. The server's own default
  // stays "all".
  const [trafficMode, setTrafficMode] = useState("human");
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState(todayISO());

  const [report, setReport] = useState({
    summary: {
      totalRevenue: 0,
      posRevenue: 0,
      totalOrders: 0,
      avgOrderValue: 0,
      totalCustomers: 0,
      totalVisits: 0,
      uniqueVisitors: 0,
      newVisitors: 0,
      returningVisitors: 0,
    },
    growth: { revenue: null, orders: null },
    funnel: {
      visitors: 0,
      productViewers: 0,
      cartViewers: 0,
      checkoutViewers: 0,
      ordersPlaced: 0,
    },
    search: { totalSearches: 0, topSearches: [], zeroResultSearches: [] },
    cartAbandonment: {
      abandonedCount: 0,
      abandonedValue: 0,
      reminderSentAwaitingRecovery: 0,
    },
    loyalty: {
      pointsEarned: 0,
      pointsRedeemed: 0,
      pointsExpired: 0,
      redemptionRate: null,
      referralSignups: 0,
      referralConversions: 0,
      referralPointsPaid: 0,
    },
    salesOverTime: [],
    ordersByStatus: [],
    topProducts: [],
    revenueByCategory: [],
    visitsOverTime: [],
    topPages: [],
    deviceBreakdown: [],
    locationBreakdown: [],
  });

  const [googleReport, setGoogleReport] = useState(null);
  const [googleReportUnavailable, setGoogleReportUnavailable] =
    useState(false);
  const [googleLoading, setGoogleLoading] = useState(true);

  // Current-state numbers (how many people have this in their wishlist /
  // cart right now, all-time view count) — not scoped to the days/custom
  // date range the rest of this page filters by, so loaded once rather
  // than re-fetched on every range change.
  const [engagement, setEngagement] = useState([]);
  const [engagementLoading, setEngagementLoading] = useState(true);
  // Views-only date filter, independent of the days/customRange above
  // (which drives the rest of the page) — null means the section's
  // default, all-time view. wishlist/cart counts never change with this,
  // they're always current-state (see the section's own note).
  const [engagementRange, setEngagementRange] = useState(null); // { startDate, endDate } | null
  const [showEngagementPicker, setShowEngagementPicker] = useState(false);
  const [engagementDraftStart, setEngagementDraftStart] = useState("");
  const [engagementDraftEnd, setEngagementDraftEnd] = useState(todayISO());
  const [usersModal, setUsersModal] = useState(null); // { productId, productName, type } | null
  const [showAbandonedCarts, setShowAbandonedCarts] = useState(false);
  // Which visitor stat tile's "View Details" is open, if any -- "all",
  // "unique", "new" or "returning" (matches getVisitLog's `view` param).
  const [visitLogView, setVisitLogView] = useState(null);
  // SC-1: which Loyalty & Referral tile's detail list is open, if any.
  const [loyaltyDetail, setLoyaltyDetail] = useState(null); // { metric, title, range }
  // SC-2: Revenue / Orders / AOV detail list, if open.
  const [salesDetail, setSalesDetail] = useState(null);
  // SC-3b: traffic section list (funnel / pages / devices / locations / searches), if open.
  const [trafficDetail, setTrafficDetail] = useState(null); // { kind, options, range } // { kind, range }

  // Clicking "7 days" then immediately "90 days" fires two overlapping
  // requests — without a stale-response guard, whichever happens to
  // resolve LAST wins, regardless of which one the UI still shows as
  // selected. On a page whose whole purpose is trusting the numbers on
  // screen, that's a real risk, not just a cosmetic flicker.
  useEffect(() => {
    let cancelled = false;

    const loadReport = async () => {
      setLoading(true);

      const response = await getReportsData(
        customRange ? { ...customRange, traffic: trafficMode } : { days, traffic: trafficMode },
      );

      if (cancelled) return;

      if (response.success) {
        setReport(response);
      }

      setLoading(false);
    };

    loadReport();

    return () => {
      cancelled = true;
    };
  }, [days, customRange, trafficMode]);

  useEffect(() => {
    // Google Analytics / Search Console only support the preset day
    // ranges here, not the arbitrary custom date picker below.
    if (customRange) return;

    let cancelled = false;

    const loadGoogleReport = async () => {
      setGoogleLoading(true);

      const response = await getGoogleReportsData(days);

      if (cancelled) return;

      if (response.success) {
        setGoogleReport(response);
        setGoogleReportUnavailable(false);
      } else {
        setGoogleReportUnavailable(true);
      }

      setGoogleLoading(false);
    };

    loadGoogleReport();

    return () => {
      cancelled = true;
    };
  }, [days, customRange]);

  useEffect(() => {
    let cancelled = false;

    const loadEngagement = async () => {
      setEngagementLoading(true);

      const response = await getProductEngagement(
        engagementRange?.startDate,
        engagementRange?.endDate,
      );

      if (cancelled) return;

      if (response.success) setEngagement(response.engagement);

      setEngagementLoading(false);
    };

    loadEngagement();

    return () => {
      cancelled = true;
    };
  }, [engagementRange]);

  const engagementRangeLabel = engagementRange
    ? `${new Date(engagementRange.startDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${new Date(engagementRange.endDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
    : "All time";

  const applyEngagementRange = () => {
    if (!engagementDraftStart || !engagementDraftEnd) return;
    setEngagementRange({ startDate: engagementDraftStart, endDate: engagementDraftEnd });
    setShowEngagementPicker(false);
  };

  const selectEngagementToday = () => {
    const iso = todayISO();
    setEngagementRange({ startDate: iso, endDate: iso });
    setShowEngagementPicker(false);
  };

  const selectEngagementYesterday = () => {
    const iso = istDateString(new Date(Date.now() - 24 * 60 * 60 * 1000));
    setEngagementRange({ startDate: iso, endDate: iso });
    setShowEngagementPicker(false);
  };

  const rangeLabel = customRange
    ? `${new Date(customRange.startDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${new Date(customRange.endDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
    : `last ${days} days`;

  // SC-1: a Loyalty & Referral tile's list starts on the same IST days as
  // the page -- the custom range, or the preset's last `days` days.
  const pageRange = () =>
    customRange
      ? { startDate: customRange.startDate, endDate: customRange.endDate }
      : {
          startDate: istDateString(new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000)),
          endDate: todayISO(),
        };

  const openLoyaltyDetail = (metric, title) => {
    setLoyaltyDetail({ metric, title, range: pageRange() });
  };

  // SC-2: kind = "revenue" | "orders" | "aov", on the page's IST days.
  // SC-3a: options = { status } for a status row, { productId | categoryId,
  // title } for a product / category row.
  // SC-3b: kind = "visits" | "searches"; see trafficDetailConfig for options.
  const openTrafficDetail = (kind, options) => {
    setTrafficDetail({ kind, options: { ...options, traffic: trafficMode }, range: pageRange() });
  };

  const openSalesDetail = (kind, options = {}) => {
    setSalesDetail({ kind, options, range: pageRange() });
  };

  const applyCustomRange = () => {
    if (!draftStart || !draftEnd) return;
    setCustomRange({ startDate: draftStart, endDate: draftEnd });
    setShowCustomPicker(false);
  };

  const selectPreset = (opt) => {
    setCustomRange(null);
    setDays(opt);
    setShowCustomPicker(false);
  };

  const [exporting, setExporting] = useState(false);

  const exportCSV = async () => {
    setExporting(true);
    const [detailsResponse, abandonedCartsResponse] = await Promise.all([
      getEngagementDetails(),
      getAbandonedCartDetails(),
    ]);
    setExporting(false);

    const { summary } = report;
    const blocks = [];

    blocks.push(`Mittal Collections Report — ${rangeLabel}`);
    blocks.push(`Traffic: ${TRAFFIC_OPTIONS.find((o) => o.value === trafficMode).label}`);
    blocks.push("");

    blocks.push("Summary");
    blocks.push(
      Papa.unparse([
        {
          "Total Revenue": summary.totalRevenue,
          "Online Sales (before discounts)": summary.revenueBreakdown?.onlineSales ?? "",
          "Delivery/COD Income": summary.revenueBreakdown?.deliveryCodIncome ?? "",
          "Online Discounts": summary.revenueBreakdown?.onlineDiscounts ?? "",
          "POS Sales (before discounts)": summary.revenueBreakdown?.posSales ?? "",
          "POS Discounts": summary.revenueBreakdown?.posDiscounts ?? "",
          Refunds: summary.revenueBreakdown?.refunds ?? "",
          "Total Orders": summary.totalOrders,
          "Avg Order Value": summary.avgOrderValue.toFixed(2),
          "Total Customers (all-time)": summary.totalCustomers,
          "Website Visits": summary.totalVisits,
          "Unique Visitors": summary.uniqueVisitors,
          "New Visitors": summary.newVisitors,
          "Returning Visitors": summary.returningVisitors,
          "Likely Automated Visits": report.trafficQuality?.likelyAutomatedVisits ?? "",
          "Visits excluding likely automated": report.trafficQuality?.humanVisits ?? "",
          "Visitors excluding likely automated": report.trafficQuality?.humanVisitors ?? "",
          "Visits including likely automated": report.trafficQuality?.allVisits ?? "",
          "Visitors including likely automated": report.trafficQuality?.allVisitors ?? "",
          "Revenue Growth %": report.growth?.revenue?.toFixed(1) ?? "",
          "Orders Growth %": report.growth?.orders?.toFixed(1) ?? "",
          "Currently Abandoned Carts": report.cartAbandonment.abandonedCount,
          "Abandoned Cart Value": report.cartAbandonment.abandonedValue,
        },
      ]),
    );

    const section = (title, rows, mapRow) => {
      if (!rows || rows.length === 0) return;
      blocks.push("");
      blocks.push(title);
      blocks.push(Papa.unparse(rows.map(mapRow)));
    };

    section(
      "Conversion Funnel",
      [
        { stage: "Website Visitors", value: report.funnel.visitors },
        { stage: "Viewed a Product", value: report.funnel.productViewers },
        { stage: "Viewed Cart", value: report.funnel.cartViewers },
        { stage: "Reached Checkout", value: report.funnel.checkoutViewers },
        { stage: "Placed an Order", value: report.funnel.ordersPlaced },
      ],
      (s) => ({ Stage: s.stage, Count: s.value }),
    );

    blocks.push("");
    blocks.push("Loyalty & Referral Performance");
    blocks.push(
      Papa.unparse([
        {
          "Points Earned": report.loyalty.pointsEarned,
          "Points Redeemed": report.loyalty.pointsRedeemed,
          "Redemption Rate %":
            report.loyalty.redemptionRate?.toFixed(1) ?? "",
          "Points Expired": report.loyalty.pointsExpired,
          "Referral Signups": report.loyalty.referralSignups,
          "Referral Conversions": report.loyalty.referralConversions,
          "Referral Points Paid Out": report.loyalty.referralPointsPaid,
          "Review Bonus Points": report.loyalty.reviewBonusPoints ?? 0,
          "Points Refunded": report.loyalty.pointsRefunded ?? 0,
          "Points Clawed Back": report.loyalty.pointsClawedBack ?? 0,
          "Points Pending Now": report.loyalty.pointsPendingNow ?? 0,
          "Points Owed Now": report.loyalty.pointsOwedNow ?? 0,
        },
      ]),
    );

    section("Top Search Queries", report.search.topSearches, (s) => ({
      Query: s.query,
      Searches: s.count,
      "Avg Results": s.avgResults,
    }));
    section(
      "Zero-Result Searches",
      report.search.zeroResultSearches,
      (s) => ({ Query: s.query, Searches: s.count }),
    );

    section("Sales by Ship Date (refunds excluded)", report.salesOverTime, (d) => ({
      Date: d._id,
      Revenue: d.revenue,
      Orders: d.orders,
    }));
    section("Top Selling Products (shipped, before discounts)", report.topProducts, (p) => ({
      Product: p.name,
      "Units Sold": p.unitsSold,
      Revenue: p.revenue,
    }));
    // Product Engagement isn't scoped to the days/custom range the rest
    // of this export is (see loadEngagement's own comment) — included
    // here anyway since this is the one export button on the page, and
    // "current status, not just this range" is noted right in the row.
    section(
      `Product Engagement (current status, views ${engagementRange ? `for ${engagementRangeLabel}` : "all-time"})`,
      engagement,
      (e) => ({
        Product: e.name,
        Views: e.views,
        "Unique Viewers": e.uniqueViewers,
        Wishlisted: e.wishlistCount,
        "In Cart": e.cartCount,
      }),
    );
    // Every wishlist/cart row, not just counts — matches what each
    // product's own drill-down modal shows, just all in one place.
    section(
      "Wishlist & Cart Details",
      detailsResponse.success ? detailsResponse.rows : [],
      (r) => ({
        Product: r.product,
        Type: r.type,
        Name: r.name,
        Mobile: r.mobile,
        Email: r.email,
        Date: r.date ? new Date(r.date).toLocaleDateString("en-IN") : "",
      }),
    );
    section(
      "Abandoned Carts (current status)",
      abandonedCartsResponse.success ? sortAbandonedCarts(abandonedCartsResponse.carts) : [],
      (c) => ({
        Name: c.name,
        Mobile: c.mobile,
        Email: c.email,
        Items: c.items.map((i) => `${i.name} x${i.quantity}`).join("; "),
        "Value (₹)": c.value,
        "Abandoned Since": c.abandonedSince
          ? new Date(c.abandonedSince).toLocaleString("en-IN")
          : "",
        "Reminder Sent": c.reminderSent ? "Yes" : "No",
      }),
    );
    section("Revenue by Category (shipped, before discounts)", report.revenueByCategory, (c) => ({
      Category: c.name,
      Revenue: c.revenue,
    }));
    section("Orders by Status", report.ordersByStatus, (s) => ({
      Status: s._id,
      Count: s.count,
    }));
    section("Most Visited Pages", report.topPages, (p) => ({
      Page: p._id,
      Visits: p.visits,
    }));
    section("Visits by Device", report.deviceBreakdown, (d) => ({
      Device: d._id,
      Visits: d.count,
    }));
    section("Visitor Locations", report.locationBreakdown, (l) => ({
      City: l.city,
      State: l.region,
      Country: l.country,
      Visits: l.visits,
      "Unique Visitors": l.uniqueVisitors,
      "Likely Automated Visits": l.likelyAutomatedVisits ?? 0,
    }));

    const blob = new Blob([blocks.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const rangeSlug = customRange
      ? `${customRange.startDate}_to_${customRange.endDate}`
      : `last-${days}-days`;

    const link = document.createElement("a");
    link.href = url;
    link.download = `mittal-collections-report-${rangeSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-500">Loading Reports...</div>
    );
  }

  const { summary } = report;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">Reports</h2>
          <p className="text-sm text-slate-500">
            Sales and traffic overview
          </p>
        </div>

        <div className="relative flex items-center gap-2">
          <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-lg p-1">
            {TRAFFIC_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={trafficMode === opt.value}
                title={opt.title}
                onClick={() => setTrafficMode(opt.value)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  trafficMode === opt.value ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-lg p-1">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => selectPreset(opt)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  !customRange && days === opt
                    ? "bg-blue-600 text-white"
                    : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                {opt} days
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowCustomPicker((v) => !v)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                customRange
                  ? "bg-blue-600 text-white"
                  : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              {customRange ? rangeLabel : "Custom"}
            </button>
          </div>

          {showCustomPicker && (
            <div className="absolute right-0 top-full mt-2 z-10 bg-white border border-slate-200 rounded-lg shadow-lg p-4 flex items-end gap-3">
              <div>
                <label htmlFor="reportsRangeFrom" className="block text-xs font-medium text-slate-500 mb-1">
                  From
                </label>
                <input
                  id="reportsRangeFrom"
                  type="date"
                  value={draftStart}
                  max={draftEnd}
                  onChange={(e) => setDraftStart(e.target.value)}
                  className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="reportsRangeTo" className="block text-xs font-medium text-slate-500 mb-1">
                  To
                </label>
                <input
                  id="reportsRangeTo"
                  type="date"
                  value={draftEnd}
                  max={todayISO()}
                  onChange={(e) => setDraftEnd(e.target.value)}
                  className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm"
                />
              </div>
              <button
                type="button"
                onClick={applyCustomRange}
                disabled={!draftStart || !draftEnd}
                className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-1.5 rounded-lg disabled:opacity-50"
              >
                Apply
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={exportCSV}
            disabled={exporting}
            className="flex items-center gap-1.5 bg-white border border-slate-300 text-slate-600 hover:bg-slate-100 text-sm font-medium px-3 py-1.5 rounded-lg transition-colors disabled:opacity-60"
          >
            <FaDownload className="text-xs" />
            {exporting ? "Preparing..." : "Export CSV"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <StatTile
          icon={<FaRupeeSign />}
          label={`Revenue — ${rangeLabel}`}
          onClick={() => openSalesDetail("revenue")}
          value={formatCurrency(summary.totalRevenue)}
          growth={report.growth?.revenue}
          subtext={[
            "Shipped orders (by ship date) − refunds (by refund date) + POS",
            `of which delivery/COD ${formatCurrency(summary.revenueBreakdown?.deliveryCodIncome || 0)}`,
            summary.revenueBreakdown?.refunds > 0
              ? `refunds ${formatCurrency(summary.revenueBreakdown.refunds)}`
              : null,
            summary.posRevenue > 0
              ? `includes ${formatCurrency(summary.posRevenue)} in-store (POS)`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
        <StatTile
          icon={<FaShoppingCart />}
          label={`Orders — ${rangeLabel}`}
          onClick={() => openSalesDetail("orders")}
          value={summary.totalOrders}
          growth={report.growth?.orders}
        />
        <StatTile
          icon={<FaChartLine />}
          label="Avg. Order Value"
          onClick={() => openSalesDetail("aov")}
          value={formatCurrency(summary.avgOrderValue)}
        />
        <StatTile
          icon={<FaUsers />}
          label="Total Customers (all-time)"
          value={summary.totalCustomers}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatTile
          icon={<FaEye />}
          label={`Website Visits — ${rangeLabel}`}
          value={formatNumber(summary.totalVisits)}
          subtext={trafficNote(report.trafficQuality, "Visits")}
          onClick={() => setVisitLogView("all")}
        />
        <StatTile
          icon={<FaUserFriends />}
          label={`Unique Visitors — ${rangeLabel}`}
          value={formatNumber(summary.uniqueVisitors)}
          subtext={trafficNote(report.trafficQuality, "Visitors")}
          onClick={() => setVisitLogView("unique")}
        />
        <StatTile
          icon={<FaUserPlus />}
          label={`New Visitors — ${rangeLabel}`}
          value={formatNumber(summary.newVisitors)}
          onClick={() => setVisitLogView("new")}
        />
        <StatTile
          icon={<FaUserCheck />}
          label={`Returning Visitors — ${rangeLabel}`}
          value={formatNumber(summary.returningVisitors)}
          onClick={() => setVisitLogView("returning")}
        />
      </div>

      <div className="bg-white border border-amber-200 bg-amber-50/40 rounded-xl p-5 mb-6">
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-semibold text-slate-800 flex items-center gap-2">
            <FaExclamationTriangle className="text-amber-500" />
            Cart Abandonment — right now
          </h3>
          {report.cartAbandonment.abandonedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAbandonedCarts(true)}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              View Details
            </button>
          )}
        </div>
        <p className="text-xs text-slate-400 mb-4">
          A live snapshot, not scoped to the date range above — an
          abandoned cart is cleared the moment it turns into an order, so
          there's no historical trail to filter by date.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <p className="text-2xl font-bold text-slate-800">
              {formatNumber(report.cartAbandonment.abandonedCount)}
            </p>
            <p className="text-sm text-slate-500">
              Carts abandoned (3+ hrs inactive)
            </p>
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-800">
              {formatCurrency(report.cartAbandonment.abandonedValue)}
            </p>
            <p className="text-sm text-slate-500">Total value at stake</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-800">
              {formatNumber(
                report.cartAbandonment.reminderSentAwaitingRecovery,
              )}
            </p>
            <p className="text-sm text-slate-500">
              Reminder sent, not yet recovered
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-1">
            Sales by ship date — {rangeLabel}
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Online orders on the day they shipped; refunds excluded from daily chart.
          </p>
          <BarTrendChart
            data={report.salesOverTime}
            valueKey="revenue"
            formatValue={formatCurrency}
            emptyText="No sales in this range yet."
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-4">
            Website Visits — {rangeLabel}
          </h3>
          <BarTrendChart
            data={report.visitsOverTime}
            valueKey="visits"
            formatValue={(v) => `${formatNumber(v)} visits`}
            emptyText="No visits recorded in this range yet."
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
        <h3 className="font-semibold text-slate-800 mb-4">
          Conversion Funnel — {rangeLabel}
        </h3>
        <ConversionFunnel
          funnel={report.funnel}
          onSelect={(stage) =>
            stage.key === "orders"
              ? openSalesDetail("orders")
              : openTrafficDetail("visits", { filters: { step: stage.key }, title: stage.label })
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-1">
            Top Search Queries — Your Site's Search Box — {rangeLabel}
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            {formatNumber(report.search.totalSearches)} total searches typed
            into your site's own search box (not Google)
          </p>
          {report.search.topSearches.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No searches recorded in this range yet.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {report.search.topSearches.map((s) => (
                <button
                  type="button"
                  key={s.query}
                  onClick={() => openTrafficDetail("searches", { query: s.query, title: `Searches — "${s.query}"` })}
                  className="w-full text-left flex items-center justify-between text-sm border-b border-slate-50 pb-2 hover:bg-slate-50 cursor-pointer"
                >
                  <span className="font-medium text-slate-700">
                    {s.query}
                  </span>
                  <span className="text-slate-500">
                    {s.count} searches · {s.avgResults} avg results
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-1">
            Zero-Result Searches — {rangeLabel}
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            Searches where customers found nothing — potential missing
            products or search gaps.
          </p>
          {report.search.zeroResultSearches.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No zero-result searches in this range. 🎉
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {report.search.zeroResultSearches.map((s) => (
                <button
                  type="button"
                  key={s.query}
                  onClick={() =>
                    openTrafficDetail("searches", { query: s.query, zero: true, title: `Zero-result searches — "${s.query}"` })
                  }
                  className="w-full text-left flex items-center justify-between text-sm border-b border-slate-50 pb-2 hover:bg-slate-50 cursor-pointer"
                >
                  <span className="font-medium text-red-700">{s.query}</span>
                  <span className="text-slate-500">{s.count}×</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
        <h3 className="font-semibold text-slate-800 mb-1">
          Google Analytics & Search Console — {rangeLabel}
        </h3>
        <p className="text-xs text-slate-400 mb-1">
          Live data pulled directly from Google — separate from this
          site's own tracking above.
        </p>
        {customRange ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            Select a preset range (7 / 30 / 90 days) above to see Google
            data — the custom date picker isn't supported here yet.
          </p>
        ) : googleLoading ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            Loading Google data…
          </p>
        ) : googleReportUnavailable ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            Google Analytics / Search Console data isn't available right
            now — check that the server's Google service account is
            configured correctly.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-4">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase mb-3">
                Analytics
              </p>
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <p className="text-xs text-slate-400">Active Users</p>
                  <p className="text-xl font-bold text-slate-800">
                    {formatNumber(googleReport.analytics.activeUsers)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Sessions</p>
                  <p className="text-xl font-bold text-slate-800">
                    {formatNumber(googleReport.analytics.sessions)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">
                    Engaged Sessions
                  </p>
                  <p className="text-xl font-bold text-slate-800">
                    {formatNumber(googleReport.analytics.engagedSessions)}
                  </p>
                  {/* GA4 counts a session "engaged" only if it lasted 10s+,
                      had a conversion, or had 2+ pageviews -- a big gap
                      from raw Sessions above is low-quality/bot traffic,
                      not real visitors (see pending_ga4_bot_filtering
                      memory). */}
                  <p className="text-[11px] text-slate-400">
                    {googleReport.analytics.sessions > 0
                      ? `${((googleReport.analytics.engagedSessions / googleReport.analytics.sessions) * 100).toFixed(0)}% of sessions`
                      : ""}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Page Views</p>
                  <p className="text-xl font-bold text-slate-800">
                    {formatNumber(googleReport.analytics.pageViews)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Engagement Rate</p>
                  <p className="text-xl font-bold text-slate-800">
                    {googleReport.analytics.engagementRate.toFixed(1)}%
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-400 mb-2">
                Top Pages (Google Analytics)
              </p>
              <RankedBarList
                items={googleReport.analytics.topPages}
                labelKey="path"
                linkLabel
                valueKey="views"
                formatValue={(v) => `${formatNumber(v)} views`}
                emptyText="No page view data yet."
              />

              <p className="text-xs text-slate-400 mb-2 mt-4">
                Sessions by Channel
              </p>
              <RankedBarList
                items={googleReport.analytics.byChannel}
                labelKey="channel"
                valueKey="sessions"
                formatValue={(v, item) =>
                  `${formatNumber(v)} sessions, ${item.engagementRate.toFixed(0)}% engaged`
                }
                emptyText="No channel data yet."
              />

              <p className="text-xs text-slate-400 mb-2 mt-4">
                Sessions by Device / Browser
              </p>
              <RankedBarList
                items={googleReport.analytics.byDevice}
                labelKey="label"
                valueKey="sessions"
                formatValue={(v, item) =>
                  `${formatNumber(v)} sessions, ${item.engagementRate.toFixed(0)}% engaged`
                }
                emptyText="No device data yet."
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase mb-3">
                Search Console
              </p>
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <p className="text-xs text-slate-400">Clicks</p>
                  <p className="text-xl font-bold text-slate-800">
                    {formatNumber(googleReport.searchConsole.clicks)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Impressions</p>
                  <p className="text-xl font-bold text-slate-800">
                    {formatNumber(googleReport.searchConsole.impressions)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">CTR</p>
                  <p className="text-xl font-bold text-slate-800">
                    {googleReport.searchConsole.ctr.toFixed(1)}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Avg Position</p>
                  <p className="text-xl font-bold text-slate-800">
                    {googleReport.searchConsole.avgPosition.toFixed(1)}
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-400 mb-2">
                Top Search Queries (Google)
              </p>
              <RankedBarList
                items={googleReport.searchConsole.topQueries}
                labelKey="query"
                valueKey="clicks"
                formatValue={(v) => `${formatNumber(v)} clicks`}
                emptyText="No search query data yet."
              />
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-4">
            Orders by Status
          </h3>
          <OrdersByStatus data={report.ordersByStatus} onSelect={(status) => openSalesDetail("orders", { status })} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-1">
            Most Visited Pages — Your Site's Tracking — {rangeLabel}
          </h3>
          <p className="text-xs text-slate-400 mb-3">
            From this site's own visit tracking (not Google Analytics)
          </p>
          <RankedBarList
            items={report.topPages}
            onSelect={(p) => openTrafficDetail("visits", { filters: { path: p._id }, title: p._id })}
            labelKey="_id"
            valueKey="visits"
            formatValue={(v) => `${formatNumber(v)} visits`}
            emptyText="No page visits recorded in this range yet."
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-4">
            Visits by Device — {rangeLabel}
          </h3>
          <RankedBarList
            items={report.deviceBreakdown}
            onSelect={(d) =>
              openTrafficDetail("visits", {
                filters: { device: d._id ?? TRAFFIC_NONE },
                title: `Visits — ${d._id || "device not recorded"}`,
              })
            }
            labelKey="_id"
            valueKey="count"
            formatValue={(v) => `${formatNumber(v)} visits`}
            emptyText="No visits recorded in this range yet."
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-4">
            Top Selling Products (shipped, before discounts)
          </h3>
          <RankedBarList
            items={report.topProducts}
            labelKey="name"
            valueKey="revenue"
            formatValue={formatCurrency}
            onSelect={(p) => p._id && openSalesDetail("items", { productId: String(p._id), title: p.name })}
            emptyText="No product sales yet."
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-semibold text-slate-800 mb-4">
            Revenue by Category (shipped, before discounts)
          </h3>
          <RankedBarList
            items={report.revenueByCategory}
            labelKey="name"
            valueKey="revenue"
            formatValue={formatCurrency}
            onSelect={(c) => openSalesDetail("items", { categoryId: c._id ? String(c._id) : "none", title: c.name })}
            emptyText="No category sales yet."
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-1">
          <h3 className="font-semibold text-slate-800">
            Product Engagement — current status
          </h3>

          <div className="relative flex items-center gap-2">
            <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-lg p-1">
              <button
                type="button"
                onClick={() => setEngagementRange(null)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  !engagementRange
                    ? "bg-blue-600 text-white"
                    : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                All time
              </button>
              <button
                type="button"
                onClick={selectEngagementToday}
                className="px-3 py-1.5 rounded-md text-sm font-medium text-slate-500 hover:bg-slate-100 transition-colors"
              >
                Today
              </button>
              <button
                type="button"
                onClick={selectEngagementYesterday}
                className="px-3 py-1.5 rounded-md text-sm font-medium text-slate-500 hover:bg-slate-100 transition-colors"
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => setShowEngagementPicker((v) => !v)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  engagementRange
                    ? "bg-blue-600 text-white"
                    : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                {engagementRange ? engagementRangeLabel : "Custom"}
              </button>
            </div>

            {showEngagementPicker && (
              <div className="absolute right-0 top-full mt-2 z-10 bg-white border border-slate-200 rounded-lg shadow-lg p-4 flex items-end gap-3">
                <div>
                  <label htmlFor="engagementRangeFrom" className="block text-xs font-medium text-slate-500 mb-1">
                    From
                  </label>
                  <input
                    id="engagementRangeFrom"
                    type="date"
                    value={engagementDraftStart}
                    max={engagementDraftEnd}
                    onChange={(e) => setEngagementDraftStart(e.target.value)}
                    className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="engagementRangeTo" className="block text-xs font-medium text-slate-500 mb-1">
                    To
                  </label>
                  <input
                    id="engagementRangeTo"
                    type="date"
                    value={engagementDraftEnd}
                    max={todayISO()}
                    onChange={(e) => setEngagementDraftEnd(e.target.value)}
                    className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={applyEngagementRange}
                  disabled={!engagementDraftStart || !engagementDraftEnd}
                  className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-1.5 rounded-lg disabled:opacity-50"
                >
                  Apply
                </button>
              </div>
            )}
          </div>
        </div>

        <p className="text-xs text-slate-400 mb-4">
          {engagementRange
            ? `Views are for ${engagementRangeLabel}; wishlist/cart counts are how many people have it right now, not a historical total.`
            : "Views are all-time; wishlist/cart counts are how many people have it right now, not a historical total."}
        </p>
        <ProductEngagementTable
          items={engagement}
          loading={engagementLoading}
          onSelectUsers={(productId, productName, type) =>
            setUsersModal({ productId, productName, type })
          }
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
        <h3 className="font-semibold text-slate-800 mb-1">
          Loyalty & Referral Performance — {rangeLabel}
        </h3>
        <p className="text-xs text-slate-400 mb-4">
          Redemption rate compares points earned and redeemed within this
          range — since points can be earned in one period and redeemed in
          another, treat it as a rough signal, not an exact cohort rate.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatTile
            icon={<FaCoins />}
            label="Points Earned"
            onClick={() => openLoyaltyDetail("earned", "Points Earned")}
            value={formatNumber(report.loyalty.pointsEarned)}
          />
          <StatTile
            icon={<FaWallet />}
            label="Points Redeemed"
            onClick={() => openLoyaltyDetail("redeemed", "Points Redeemed")}
            value={
              report.loyalty.redemptionRate === null
                ? formatNumber(report.loyalty.pointsRedeemed)
                : `${formatNumber(report.loyalty.pointsRedeemed)} (${report.loyalty.redemptionRate.toFixed(0)}%)`
            }
          />
          <StatTile
            icon={<FaHourglassEnd />}
            label="Points Expired"
            onClick={() => openLoyaltyDetail("expired", "Points Expired")}
            value={formatNumber(report.loyalty.pointsExpired)}
          />
          <StatTile
            icon={<FaGift />}
            label="Referral Bonus Paid"
            onClick={() => openLoyaltyDetail("referralBonus", "Referral Bonus Paid")}
            value={formatNumber(report.loyalty.referralPointsPaid)}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <StatTile
            icon={<FaUserPlus />}
            label={`Referral Signups — ${rangeLabel}`}
            onClick={() => openLoyaltyDetail("referralSignups", "Referral Signups")}
            value={formatNumber(report.loyalty.referralSignups)}
          />
          <StatTile
            icon={<FaUserCheck />}
            label={`Referral Conversions — ${rangeLabel}`}
            onClick={() => openLoyaltyDetail("referralConversions", "Referral Conversions")}
            value={formatNumber(report.loyalty.referralConversions)}
          />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mt-4">
          <StatTile
            icon={<FaGift />}
            label="Review Bonus Points"
            onClick={() => openLoyaltyDetail("reviewBonus", "Review Bonus Points")}
            value={formatNumber(report.loyalty.reviewBonusPoints ?? 0)}
          />
          <StatTile
            icon={<FaGift />}
            label="Points Refunded"
            onClick={() => openLoyaltyDetail("refunded", "Points Refunded")}
            value={formatNumber(report.loyalty.pointsRefunded ?? 0)}
          />
          <StatTile
            icon={<FaHourglassEnd />}
            label="Points Clawed Back"
            onClick={() => openLoyaltyDetail("clawedBack", "Points Clawed Back")}
            value={formatNumber(report.loyalty.pointsClawedBack ?? 0)}
          />
          <StatTile
            icon={<FaHourglassEnd />}
            label="Pending Now (return window)"
            onClick={() => openLoyaltyDetail("pendingNow", "Pending Now (return window)")}
            value={formatNumber(report.loyalty.pointsPendingNow ?? 0)}
          />
          <StatTile
            icon={<FaHourglassEnd />}
            label="Owed Now (after clawbacks)"
            onClick={() => openLoyaltyDetail("owedNow", "Owed Now (after clawbacks)")}
            value={formatNumber(report.loyalty.pointsOwedNow ?? 0)}
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
        <h3 className="font-semibold text-slate-800 mb-4">
          Visitor Locations — {rangeLabel}
        </h3>

        {report.locationBreakdown.length === 0 ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            No visits recorded in this range yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">
                    City
                  </th>
                  <th className="text-left px-4 py-2.5 font-semibold">
                    State
                  </th>
                  <th className="text-left px-4 py-2.5 font-semibold">
                    Country
                  </th>
                  <th className="text-right px-4 py-2.5 font-semibold">
                    Visits
                  </th>
                  <th className="text-right px-4 py-2.5 font-semibold">
                    Unique Visitors
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.locationBreakdown.map((loc, index) => (
                  <tr key={index}>
                    <td className="px-4 py-2.5 text-slate-700">
                      {loc.key ? (
                        <button
                          type="button"
                          className="text-blue-700 hover:underline text-left"
                          onClick={() =>
                            openTrafficDetail("visits", {
                              filters: {
                                country: loc.key.country ?? TRAFFIC_NONE,
                                region: loc.key.region ?? TRAFFIC_NONE,
                                city: loc.key.city ?? TRAFFIC_NONE,
                              },
                              title: `Visits — ${loc.city}, ${loc.region}`,
                            })
                          }
                        >
                          {loc.city}
                        </button>
                      ) : (
                        loc.city
                      )}
                      {loc.likelyAutomatedVisits > 0 && (
                        <span className="ml-2 inline-block rounded bg-amber-100 text-amber-800 text-xs px-1.5 py-0.5" title={LIKELY_AUTOMATED_RULE}>
                          {loc.likelyAutomatedVisits === loc.visits
                            ? "Likely automated"
                            : `${formatNumber(loc.likelyAutomatedVisits)} likely automated`}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {loc.region}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {loc.country}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-700">
                      {formatNumber(loc.visits)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-700">
                      {formatNumber(loc.uniqueVisitors)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {usersModal && (
        <ProductUsersModal
          productId={usersModal.productId}
          productName={usersModal.productName}
          type={usersModal.type}
          dateRange={usersModal.type === "views" ? engagementRange : null}
          onClose={() => setUsersModal(null)}
        />
      )}

      {showAbandonedCarts && (
        <AbandonedCartsModal onClose={() => setShowAbandonedCarts(false)} />
      )}

      {trafficDetail && (
        <DetailListModal
          key={`traffic:${JSON.stringify(trafficDetail.options)}`}
          {...trafficDetailProps(trafficDetail.kind, trafficDetail.options)}
          initialRange={trafficDetail.range}
          onClose={() => setTrafficDetail(null)}
        />
      )}
      {salesDetail && (
        <DetailListModal
          key={`${salesDetail.kind}:${JSON.stringify(salesDetail.options)}`}
          {...salesDetailProps(salesDetail.kind, salesDetail.options)}
          initialRange={salesDetail.range}
          onClose={() => setSalesDetail(null)}
        />
      )}
      {loyaltyDetail && (
        <DetailListModal
          key={`loyalty:${loyaltyDetail.metric}`}
          {...loyaltyDetailProps(loyaltyDetail.metric, loyaltyDetail.title)}
          initialRange={loyaltyDetail.range}
          onClose={() => setLoyaltyDetail(null)}
        />
      )}
      {visitLogView && (
        <VisitLogModal
          view={visitLogView}
          days={days}
          customRange={customRange}
          traffic={trafficMode}
          onClose={() => setVisitLogView(null)}
        />
      )}
    </div>
  );
}

export default AdminReports;

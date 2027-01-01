import { useCallback, useEffect, useRef, useState } from "react";

import {
  listCustomerReviews,
  getCustomerReview,
  updateCustomerReviewStatus,
  redactCustomerReview,
} from "../../services/adminCustomerReviewService";

const TYPE_LABEL = { product: "Product", website: "Website", service: "Service", overall: "Overall" };
const STATUS_LABEL = { pending: "Pending", approved: "Approved", rejected: "Rejected", deleted: "Deleted" };
const STATUS_STYLE = {
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-green-100 text-green-900",
  rejected: "bg-red-100 text-red-900",
  deleted: "bg-slate-200 text-slate-700",
};
const ACTION_LABEL = {
  approved: "Approve",
  rejected: "Reject",
  deleted: "Delete",
  pending: "Move back to pending",
  removal: "Remove at customer's request",
};

// Must match REASON_CODES in server/utils/customerReviewConfig.js.
const REASONS = [
  ["spam", "Spam or fake"],
  ["abusive", "Abusive language"],
  ["personal_info", "Personal information"],
  ["irrelevant", "Not about our shop"],
  ["illegal", "Illegal content"],
  ["duplicate", "Duplicate"],
  ["customer_request", "Customer asked for removal"],
  ["other", "Other (explain below)"],
];
const REASON_LABEL = Object.fromEntries(REASONS);
// Has its own form, because it needs a date and cannot be undone.
const REMOVAL = "customer_request";

const HISTORY_LABEL = {
  submitted: "Received",
  redacted: "Text hidden/restored",
  contact_cleared: "Old contact details deleted",
};

// India calendar day, YYYY-MM-DD, as a date input wants it.
const istDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const fmtDay = (d) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });

const fmt = (d) => (d ? new Date(d).toLocaleString("en-IN") : "—");
const input = "border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white";
const button = "px-3 py-2 rounded-lg text-sm disabled:opacity-50";

function Stars({ value }) {
  return (
    <span role="img" aria-label={`${value} out of 5 stars`} className="text-amber-600 whitespace-nowrap">
      {"★".repeat(value)}
      <span className="text-slate-300">{"★".repeat(5 - value)}</span>
    </span>
  );
}

function StatusBadge({ status }) {
  return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

function Detail({ id, onClose, onChanged }) {
  const [review, setReview] = useState(null);
  const [nextStatuses, setNextStatuses] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // "rejected", "deleted" or "removal" while that form is open.
  const [asking, setAsking] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [reason, setReason] = useState("");
  const [requestedOn, setRequestedOn] = useState("");
  const [today] = useState(() => istDay(Date.now()));
  const [hide, setHide] = useState("");
  const headingRef = useRef(null);

  const load = useCallback(async () => {
    const res = await getCustomerReview(id);
    if (res.success) {
      setReview(res.review);
      setNextStatuses(res.nextStatuses || []);
    } else setError(res.message || "Unable to load this review");
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const loaded = Boolean(review);
  useEffect(() => {
    if (loaded) headingRef.current?.focus();
  }, [loaded]);

  const act = async (request) => {
    setBusy(true);
    setError("");
    const res = await request();
    if (res.success) {
      setAsking("");
      setReasonCode("");
      setReason("");
      setRequestedOn("");
      setHide("");
      onChanged();
    } else setError(res.message || "Something went wrong");
    // Reload after a failure too: it may mean someone else changed it.
    await load();
    setBusy(false);
  };

  const changeStatus = (status) =>
    act(() => updateCustomerReviewStatus(id, { status, expectedStatus: review.status, reasonCode, reason }));

  const recordRemoval = () =>
    act(() =>
      updateCustomerReviewStatus(id, { status: "deleted", expectedStatus: review.status, reasonCode: REMOVAL, reason, requestedOn }),
    );

  const chooseStatus = (status) => {
    setError("");
    if (status === "rejected" || status === "deleted") setAsking(status);
    else changeStatus(status);
  };

  if (!review) {
    return (
      <p role={error ? "alert" : "status"} className="p-4 text-sm text-slate-600">
        {error || "Loading…"}
      </p>
    );
  }

  const hidePieces = hide.split("\n").map((s) => s.trim()).filter(Boolean);
  const line = (label, value) =>
    value ? (
      <div className="sm:flex gap-3 py-1">
        <dt className="sm:w-40 flex-none text-slate-500">{label}</dt>
        <dd className="text-slate-900 break-words min-w-0">{value}</dd>
      </div>
    ) : null;

  return (
    <section aria-label={`Review ${review.reviewNo}`} className="border border-slate-200 rounded-xl bg-white p-5 mt-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
            {review.reviewNo} <StatusBadge status={review.status} />
          </h2>
          <p className="text-xs text-slate-500">
            {TYPE_LABEL[review.type]} · Received {fmt(review.createdAt)}
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-sm text-slate-600 hover:text-slate-900" aria-label="Close details">
          ✕ Close
        </button>
      </div>

      {!review.publishConsent && (
        <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 mb-3">
          Private feedback: the customer did not agree to publish this, so it cannot be approved.
        </p>
      )}
      {review.publishConsent && (
        <p className="text-sm bg-green-50 border border-green-200 text-green-900 rounded-lg px-3 py-2 mb-3">
          {review.status === "approved"
            ? "Approved: the homepage shows the newest 20 approved reviews, with rating, short name and city. Move it back to pending to take it down."
            : "The customer agreed to publish this. Approving it shows the text, rating, short name (such as Asha G.) and city on the homepage."}
        </p>
      )}
      {review.wantsReply && (
        <p className="text-sm bg-blue-50 border border-blue-200 text-blue-900 rounded-lg px-3 py-2 mb-3">
          The customer has asked for a reply.
        </p>
      )}

      {review.removalRequestedAt && (
        <p className="text-sm bg-red-50 border border-red-200 text-red-900 rounded-lg px-3 py-2 mb-3">
          The customer asked for removal on {fmtDay(review.removalRequestedAt)}. It cannot be restored and will be deleted for
          good within 30 days of that date.
        </p>
      )}

      <Stars value={review.rating} />
      {review.title && <h3 className="font-semibold mt-1 break-words">{review.title}</h3>}
      <p className="whitespace-pre-line break-words my-2">{review.content}</p>
      {review.publicText !== null && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 my-3 text-sm">
          <p className="text-slate-500 text-xs mb-1">Public version (personal details hidden)</p>
          {review.publicTitle && <p className="font-semibold break-words">{review.publicTitle}</p>}
          <p className="whitespace-pre-line break-words">{review.publicText}</p>
        </div>
      )}

      <dl className="text-sm my-4">
        {line("Topics", review.topics?.join(", "))}
        {line("Product", review.product?.name || review.productText)}
        {line("Name", review.name)}
        {line("City", review.location)}
        {line("Mobile (private)", review.mobile)}
        {line("Email (private)", review.email)}
        {line("Order no. (unchecked)", review.orderNumber)}
        {line("Privacy notice accepted", `${fmt(review.detailsConsentAt)} (${review.detailsConsentVersion})`)}
        {line("Consent to publish", review.publishConsent ? `Given ${fmt(review.consentAt)}` : "Not given")}
      </dl>

      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}

      <div className="flex flex-wrap gap-2 mb-4">
        {nextStatuses.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy || (s === "approved" && !review.publishConsent)}
            onClick={() => chooseStatus(s)}
            className={`${button} ${s === "approved" ? "bg-green-700 text-white" : "border border-slate-300 bg-white"}`}
          >
            {ACTION_LABEL[s]}
          </button>
        ))}
        {!review.removalRequestedAt && (
          <button type="button" disabled={busy} onClick={() => { setError(""); setAsking("removal"); }} className={`${button} border border-red-300 text-red-800 bg-white`}>
            {ACTION_LABEL.removal}
          </button>
        )}
      </div>

      {asking && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (asking === "removal") recordRemoval();
            else changeStatus(asking);
          }}
          className="border border-slate-200 rounded-lg p-3 mb-4 space-y-2"
        >
          <p className="text-sm font-medium">{asking === "removal" ? "Remove this review because the customer asked?" : `${ACTION_LABEL[asking]} this review?`}</p>
          <p className="text-xs text-slate-600">
            {asking === "removal"
              ? "This cannot be undone. First check that the request is from the person who wrote the review."
              : "A review is not rejected just for being negative. You can move it back to pending later."}
          </p>
          {asking === "removal" ? (
            <label className="block text-sm">
              <span className="block text-slate-600 mb-1">Day the customer asked</span>
              <input type="date" required min={istDay(review.createdAt)} max={today} className={input} value={requestedOn} onChange={(e) => setRequestedOn(e.target.value)} />
            </label>
          ) : (
            <label className="block text-sm">
              <span className="block text-slate-600 mb-1">Reason</span>
              <select required className={`${input} w-full`} value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
                <option value="">Choose a reason</option>
                {REASONS.filter(([value]) => value !== REMOVAL).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm">
            <span className="block text-slate-600 mb-1">Details{reasonCode === "other" ? "" : " (optional)"}</span>
            <textarea
              rows={2}
              maxLength={500}
              required={reasonCode === "other"}
              className={`${input} w-full`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button disabled={busy} className={`${button} bg-red-700 text-white`}>Confirm {asking === "removal" ? "removal" : ACTION_LABEL[asking].toLowerCase()}</button>
            <button type="button" disabled={busy} onClick={() => setAsking("")} className={`${button} border border-slate-300`}>Cancel</button>
          </div>
        </form>
      )}

      {review.status !== "deleted" && (
        <details className="mb-4 text-sm">
          <summary className="cursor-pointer font-semibold">Hide personal details</summary>
          <p className="text-slate-600 my-2">
            Copy the exact words to hide (phone number, address, someone&apos;s name), one per line. They show as •••.
            The customer&apos;s original stays saved, and nothing else can be changed.
          </p>
          <label htmlFor="cr-hide" className="sr-only">Words to hide, one per line</label>
          <textarea id="cr-hide" rows={3} className={`${input} w-full`} value={hide} onChange={(e) => setHide(e.target.value)} />
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              disabled={busy || hidePieces.length === 0}
              onClick={() => act(() => redactCustomerReview(id, hidePieces))}
              className={`${button} bg-slate-800 text-white`}
            >
              Hide these words
            </button>
            {review.publicText !== null && (
              <button type="button" disabled={busy} onClick={() => act(() => redactCustomerReview(id, []))} className={`${button} border border-slate-300`}>
                Show original again
              </button>
            )}
          </div>
        </details>
      )}

      <h3 className="font-semibold text-sm mb-2">History</h3>
      <ul className="text-sm space-y-1">
        {review.history.map((h, i) => (
          <li key={i} className="text-slate-700 break-words">
            <strong>
              {HISTORY_LABEL[h.action] || `${STATUS_LABEL[h.from]} → ${STATUS_LABEL[h.to]}`}
            </strong>
            {h.reasonCode && ` · ${REASON_LABEL[h.reasonCode] || h.reasonCode}`}
            {h.reason && ` · ${h.reason}`}
            <span className="text-xs text-slate-500"> · {h.byName || "admin"} · {fmt(h.at)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const EMPTY_FILTERS = { search: "", type: "", status: "", rating: "" };

function AdminCustomerReviews() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [query, setQuery] = useState({ ...EMPTY_FILTERS, page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    // Only the newest request may update the list.
    const mine = ++latest.current;
    const res = await listCustomerReviews(query);
    if (mine !== latest.current) return;
    if (res.success) {
      setData(res);
      setError("");
    } else setError(res.message || "Unable to load reviews");
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const goTo = (page) => setQuery((q) => ({ ...q, page }));

  return (
    <div>
      <h1 className="text-2xl font-bold mb-1">Customer Reviews</h1>
      <p className="text-sm text-slate-500 mb-4">
        Feedback left without an account. It is separate from product reviews and never changes product ratings or points.
      </p>
      {data && !data.submissionsOpen && (
        <p role="status" className="text-sm bg-slate-50 border border-slate-200 text-slate-700 rounded-lg px-3 py-2 mb-4">
          Customers cannot send reviews yet: this feature is switched off.
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ ...filters, page: 1 });
        }}
        className="flex flex-wrap gap-2 mb-4"
      >
        <input aria-label="Search" className={`${input} flex-1 min-w-[200px]`} placeholder="Search name, review no., product, order no., text" maxLength={100} value={filters.search} onChange={setF("search")} />
        <select aria-label="Type" className={input} value={filters.type} onChange={setF("type")}>
          <option value="">All types</option>
          {Object.entries(TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Status" className={input} value={filters.status} onChange={setF("status")}>
          <option value="">All except deleted</option>
          {Object.entries(STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Rating" className={input} value={filters.rating} onChange={setF("rating")}>
          <option value="">All ratings</option>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star</option>)}
        </select>
        <button className={`${button} bg-blue-900 text-white`}>Filter</button>
      </form>

      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}

      {!data ? (
        !error && <p role="status" className="p-6 text-center text-slate-500">Loading…</p>
      ) : data.reviews.length === 0 ? (
        <p className="p-6 text-center text-slate-500 border border-slate-200 rounded-xl bg-white">No reviews found.</p>
      ) : (
        <>
          <p className="text-sm text-slate-500 mb-2">{data.total} found</p>
          <ul className="space-y-2">
            {data.reviews.map((r) => (
              <li key={r._id}>
                <button
                  type="button"
                  aria-expanded={openId === r._id}
                  onClick={() => setOpenId(openId === r._id ? null : r._id)}
                  className="w-full text-left border border-slate-200 rounded-xl bg-white p-3 hover:bg-slate-50"
                >
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <Stars value={r.rating} />
                    <span className="font-medium break-words min-w-0">{r.name || "No name"}</span>
                    <span className="text-slate-500">{TYPE_LABEL[r.type]}</span>
                    <StatusBadge status={r.status} />
                    {!r.publishConsent && <span className="text-xs text-amber-800">Private</span>}
                    {r.wantsReply && <span className="text-xs text-blue-800">Wants a reply</span>}
                  </span>
                  <span className="block text-sm text-slate-700 mt-1 line-clamp-2 break-words">{r.title || r.content}</span>
                  <span className="block text-xs text-slate-500 mt-1">{r.reviewNo} · {fmt(r.createdAt)}</span>
                </button>
                {openId === r._id && <Detail id={r._id} onClose={() => setOpenId(null)} onChanged={load} />}
              </li>
            ))}
          </ul>
        </>
      )}

      {data && data.pages > 1 && (
        <div className="flex items-center gap-3 mt-3 text-sm">
          <button type="button" disabled={query.page <= 1} onClick={() => goTo(query.page - 1)} className={`${button} border border-slate-300`}>Previous</button>
          <span>Page {data.page} of {data.pages}</span>
          <button type="button" disabled={query.page >= data.pages} onClick={() => goTo(query.page + 1)} className={`${button} border border-slate-300`}>Next</button>
        </div>
      )}
    </div>
  );
}

export default AdminCustomerReviews;

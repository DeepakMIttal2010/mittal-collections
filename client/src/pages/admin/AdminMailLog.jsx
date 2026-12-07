import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FaEnvelopeOpenText } from "react-icons/fa";

import CustomerPicker from "../../components/admin/CustomerPicker";
import MailLogTable from "../../components/admin/MailLogTable";
import {
  downloadMailLogsCsv,
  getCustomerById,
  getCustomerNotifications,
  getMailLogs,
} from "../../services/adminMailLogService";
import { getCurrentAdminUser } from "../../services/authService";
import {
  MAIL_TYPE_LABELS,
  NOTIFICATION_TYPE_LABELS,
  SKIP_REASON_FILTER_LABELS,
  STATUS_LABELS,
  formatIst,
} from "../../utils/mailLogLabels";

// A2 Communication History: which emails went to a customer, which failed,
// which were deliberately skipped (and why), and -- on a separate tab -- the
// customer's in-site bell notifications. Read-only; Full Admin only (the
// generic permission guard lets this path through, so the page checks it
// itself, and the server refuses restricted staff anyway).
// "Sent / Accepted" means the email service took the email. It does not
// prove the customer received it.

const PAGE_SIZES = [25, 50, 100];
const EMPTY_FILTERS = { customer: "", from: "", to: "", type: "", status: "", reasonCode: "", order: "", audience: "" };
const DEBOUNCE_MS = 400;

const inputClass =
  "border border-slate-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";

function Field({ id, label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-slate-600">
        {label}
      </label>
      {children}
    </div>
  );
}

function Pager({ page, totalPages, total, noun, loading, onPage }) {
  return (
    <div className="flex items-center justify-between mt-4 text-sm text-slate-600">
      <span>
        {total} {noun} · page {page} of {totalPages}
      </span>
      <div className="flex gap-2">
        <button type="button" className="border border-slate-300 rounded-lg px-3 py-1.5 disabled:opacity-50" disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button type="button" className="border border-slate-300 rounded-lg px-3 py-1.5 disabled:opacity-50" disabled={page >= totalPages || loading} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

function AccessRestricted() {
  return (
    <div className="max-w-lg mx-auto px-4 py-24 text-center">
      <p className="text-sm font-semibold text-amber-600 mb-3">Access restricted</p>
      <h1 className="text-2xl font-bold text-slate-900 mb-4">You don&apos;t have access to this section</h1>
      <p className="text-slate-600">Communication History is available to the Full Admin only.</p>
    </div>
  );
}

// ---------------- Email Log tab ----------------
// `selected` is the customer chosen from the suggestions (shared with the Bell
// tab); `customerId` is that customer's id, or the id from a deep link that is
// still being looked up. A chosen customer filters by id; words that were not
// picked from the suggestions stay a free-text filter (guest and owner
// addresses are not customers). Never both at once.
function EmailLogTab({ initialText, customerId, selected, onSelect, onClear }) {
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS, customer: initialText });
  const [applied, setApplied] = useState(filters);
  const [limit, setLimit] = useState(PAGE_SIZES[0]);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ items: [], total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exportNote, setExportNote] = useState("");

  // Typing waits a moment before asking the server; picking from a list is
  // applied straight away through the same short delay.
  useEffect(() => {
    const timer = setTimeout(() => {
      setApplied(filters);
      setPage(1);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filters]);

  const params = useMemo(
    () => ({
      ...applied,
      customer: customerId ? "" : applied.customer.trim(),
      customerId: customerId || "",
      order: applied.order.trim(),
    }),
    [applied, customerId],
  );

  useEffect(() => {
    setPage(1);
  }, [customerId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getMailLogs({ ...params, page, limit }).then((data) => {
      if (cancelled) return;
      if (data.success) {
        setResult({ items: data.items || [], total: data.total || 0, totalPages: data.totalPages || 1 });
        setError("");
      } else {
        setError(data.message || "Unable to load the email log");
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [params, page, limit]);

  const set = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));

  const exportCsv = async () => {
    setExportNote("Preparing the file…");
    const data = await downloadMailLogsCsv(params);
    if (!data.success) {
      setExportNote(data.message);
      return;
    }
    const url = URL.createObjectURL(data.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = data.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportNote(data.truncated ? "Only the newest 5,000 emails were exported. Narrow the filters to get the rest." : "");
  };

  return (
    <div>
      <form onSubmit={(event) => event.preventDefault()} className="bg-white border border-slate-200 rounded-xl shadow-sm p-4 mb-5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
        <CustomerPicker
          id="ml-customer"
          value={selected}
          text={filters.customer}
          onTextChange={(text) => setFilters((current) => ({ ...current, customer: text }))}
          onSelect={(customer) => {
            setFilters((current) => ({ ...current, customer: "" }));
            onSelect(customer);
          }}
          onClear={onClear}
          placeholder="Name or email"
        />
        <Field id="ml-from" label="From date">
          <input id="ml-from" type="date" className={inputClass} value={filters.from} onChange={set("from")} />
        </Field>
        <Field id="ml-to" label="To date">
          <input id="ml-to" type="date" className={inputClass} value={filters.to} onChange={set("to")} />
        </Field>
        <Field id="ml-order" label="Order">
          <input id="ml-order" className={inputClass} placeholder="Order number (last 8 characters)" value={filters.order} onChange={set("order")} />
        </Field>
        <Field id="ml-type" label="Email type">
          <select id="ml-type" className={inputClass} value={filters.type} onChange={set("type")}>
            <option value="">All types</option>
            {Object.entries(MAIL_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="ml-status" label="Status">
          <select id="ml-status" className={inputClass} value={filters.status} onChange={set("status")}>
            <option value="">Any status</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="ml-reason" label="Skip reason">
          <select id="ml-reason" className={inputClass} value={filters.reasonCode} onChange={set("reasonCode")}>
            <option value="">Any reason</option>
            {Object.entries(SKIP_REASON_FILTER_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="ml-audience" label="Show">
          <select id="ml-audience" className={inputClass} value={filters.audience} onChange={set("audience")}>
            <option value="">Customers&apos; emails</option>
            <option value="admin">Owner&apos;s copies only</option>
            <option value="all">Everything</option>
          </select>
        </Field>
        <Field id="ml-limit" label="Rows per page">
          <select
            id="ml-limit"
            className={inputClass}
            value={limit}
            onChange={(event) => {
              setLimit(Number(event.target.value));
              setPage(1);
            }}
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end">
          <button type="button" onClick={exportCsv} className="bg-blue-900 hover:bg-blue-950 text-white text-sm font-semibold rounded-lg px-4 py-2">
            Export CSV
          </button>
        </div>
      </form>

      {exportNote && <p className="text-sm text-amber-700 mb-3">{exportNote}</p>}
      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}

      <MailLogTable rows={result.items} loading={loading} />
      <Pager page={page} totalPages={result.totalPages} total={result.total} noun="emails" loading={loading} onPage={setPage} />
    </div>
  );
}

// ---------------- Customer bell notifications tab ----------------
// `customer` is the customer chosen in either tab (kept by the page).
function BellTab({ customer, onSelect, onClear }) {
  const [typeFilter, setTypeFilter] = useState("");
  const [readFilter, setReadFilter] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ items: [], total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setPage(1);
  }, [customer?.id]);

  useEffect(() => {
    if (!customer) return undefined;
    let cancelled = false;
    setLoading(true);
    getCustomerNotifications({ customerId: customer.id, type: typeFilter, isRead: readFilter, page, limit: 25 }).then((data) => {
      if (cancelled) return;
      if (data.success) {
        setResult({ items: data.items || [], total: data.total || 0, totalPages: data.totalPages || 1 });
        setError("");
      } else {
        setError(data.message || "Unable to load the notifications");
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [customer, typeFilter, readFilter, page]);

  return (
    <div>
      <p className="text-sm text-slate-500 mb-4">
        These are the notices a customer sees under the bell icon on the site. They are separate from emails and are
        shown here for reading only.
      </p>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-4 mb-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
        <CustomerPicker id="bell-customer" value={customer} onSelect={onSelect} onClear={onClear} placeholder="Search name or email" />
        <Field id="bell-type" label="Notice type">
          <select id="bell-type" className={inputClass} value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setPage(1); }}>
            <option value="">All notice types</option>
            {Object.entries(NOTIFICATION_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="bell-read" label="Seen by customer">
          <select id="bell-read" className={inputClass} value={readFilter} onChange={(event) => { setReadFilter(event.target.value); setPage(1); }}>
            <option value="">Seen or not</option>
            <option value="false">Not seen yet</option>
            <option value="true">Already seen</option>
          </select>
        </Field>
      </div>

      {!customer && <p className="text-sm text-slate-500">Choose a customer to see their notifications.</p>}

      {customer && (
        <>
          <p className="text-sm text-slate-700 mb-3">
            Showing notifications for <strong>{customer.name}</strong> ({customer.email}).
          </p>
          {error && <p className="text-sm text-red-600 mb-4">{error}</p>}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Date &amp; time</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Title</th>
                  <th className="px-3 py-2">Message</th>
                  <th className="px-3 py-2">Read</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((note) => (
                  <tr key={note.id} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatIst(note.createdAt)}</td>
                    <td className="px-3 py-2 text-slate-700">{NOTIFICATION_TYPE_LABELS[note.type] || note.type}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{note.title}</td>
                    <td className="px-3 py-2 text-slate-600 break-words">{note.message || "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${note.isRead ? "bg-slate-100 text-slate-600" : "bg-blue-50 text-blue-700"}`}>
                        {note.isRead ? "Read" : "Unread"}
                      </span>
                    </td>
                  </tr>
                ))}
                {!loading && result.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                      No notifications for these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager page={page} totalPages={result.totalPages} total={result.total} noun="notifications" loading={loading} onPage={setPage} />
        </>
      )}
    </div>
  );
}

// ---------------- page ----------------
const TABS = [
  { id: "emails", label: "Email Log" },
  { id: "bell", label: "Customer Bell Notifications" },
];

function MailLogView() {
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState("emails");

  // The customer chosen in either tab ({ id, name, email }) is kept here, so
  // both tabs always show the same customer. A link from a customer's page
  // (?customerId=) looks the customer up once; the id filters straight away,
  // before the name arrives. The older ?customer=<text> link still pre-fills
  // the Email Log's free-text filter.
  const linkedId = searchParams.get("customerId") || "";
  const [selected, setSelected] = useState(null);
  const [lookingUp, setLookingUp] = useState(Boolean(linkedId));

  useEffect(() => {
    if (!linkedId) return undefined;
    let cancelled = false;
    getCustomerById(linkedId).then((data) => {
      if (cancelled) return;
      if (data.success && data.items?.[0]) setSelected(data.items[0]);
      setLookingUp(false);
    });
    return () => {
      cancelled = true;
    };
  }, [linkedId]);

  const customerId = selected?.id || (lookingUp ? linkedId : "");
  const clearCustomer = () => {
    setSelected(null);
    setLookingUp(false);
  };

  return (
    <div className="p-4 md:p-6" data-testid="mail-log-page">
      <div className="flex items-center gap-3 mb-1">
        <FaEnvelopeOpenText className="text-slate-500" />
        <h1 className="text-2xl font-bold text-slate-800">Communication History</h1>
      </div>
      <p className="text-sm text-slate-500 mb-5">
        What was sent to customers, what failed, and what was deliberately not sent (with the reason). Email history
        is available from 6 December 2026. Earlier emails are not included, and emails are kept for one year.
        &ldquo;Sent / Accepted&rdquo; means the email service took the email; it does not confirm the
        customer&apos;s inbox received it.
      </p>

      <div role="tablist" aria-label="Communication history" className="flex gap-2 border-b border-slate-200 mb-5">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`mail-log-tab-${item.id}`}
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === item.id ? "border-blue-900 text-blue-900" : "border-transparent text-slate-500 hover:text-slate-700"}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-labelledby={`mail-log-tab-${tab}`}>
        {tab === "emails" ? (
          <EmailLogTab
            initialText={searchParams.get("customer") || ""}
            customerId={customerId}
            selected={selected}
            onSelect={setSelected}
            onClear={clearCustomer}
          />
        ) : (
          <BellTab customer={selected} onSelect={setSelected} onClear={clearCustomer} />
        )}
      </div>
    </div>
  );
}

function AdminMailLog() {
  const user = getCurrentAdminUser();
  const isFullAdmin = user?.role === "admin" && !user?.adminRole;
  return isFullAdmin ? <MailLogView /> : <AccessRestricted />;
}

export default AdminMailLog;

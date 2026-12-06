import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import MailLogTable from "./MailLogTable";
import { getMailLogs } from "../../services/adminMailLogService";

// The "Communication History" section of one customer's page: the latest
// emails (and skipped ones, with the reason) for that customer only.
// Full Admin only -- the caller does not render it for restricted staff, and
// the server refuses them anyway.
function CustomerCommunicationHistory({ customerId, customerEmail }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getMailLogs({ customerId, limit: 25 }).then((data) => {
      if (cancelled) return;
      if (data.success) {
        setRows(data.items || []);
        setTotal(data.total || 0);
        setError("");
      } else {
        setError(data.message || "Unable to load the email log");
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  return (
    <section className="mt-8" aria-labelledby="customer-communication-history">
      <div className="flex items-center justify-between mb-3">
        <h3 id="customer-communication-history" className="text-lg font-semibold text-slate-800">
          Communication History
        </h3>
        <Link
          to={`/admin/mail-log?customer=${encodeURIComponent(customerEmail || "")}`}
          className="text-sm text-blue-600 hover:underline"
        >
          Open full history
        </Link>
      </div>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      <MailLogTable rows={rows} loading={loading} showCustomer={false} emptyText="No emails recorded for this customer yet." />
      {total > rows.length && <p className="text-xs text-slate-500 mt-2">Showing the latest {rows.length} of {total} emails.</p>}
    </section>
  );
}

export default CustomerCommunicationHistory;

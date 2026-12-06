import { Link } from "react-router-dom";

import { STATUS_LABELS, STATUS_STYLES, formatIst, mailTypeLabel, reasonText } from "../../utils/mailLogLabels";

// One table for the Communication History page and the customer's own page.
// Read-only: it only shows rows the server sent.
function MailLogTable({ rows, loading, showCustomer = true, emptyText = "No emails for these filters." }) {
  const columns = showCustomer ? 7 : 6;

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2">Date &amp; time</th>
            {showCustomer && <th className="px-3 py-2">Customer</th>}
            <th className="px-3 py-2">Email</th>
            <th className="px-3 py-2">Subject</th>
            <th className="px-3 py-2">Order</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Reason</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-slate-100 align-top">
              <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatIst(row.createdAt)}</td>
              {showCustomer && (
                <td className="px-3 py-2">
                  <div className="font-medium text-slate-800">
                    {row.customer?.id ? (
                      <Link to={`/admin/customers/${row.customer.id}`} className="hover:underline">
                        {row.customer.name || "—"}
                      </Link>
                    ) : (
                      "Not a registered customer"
                    )}
                  </div>
                  <div className="text-xs text-slate-500 break-all">{row.recipient || "No email address"}</div>
                </td>
              )}
              <td className="px-3 py-2 text-slate-700">
                {mailTypeLabel(row)}
                {row.audience === "admin" && <div className="text-xs text-slate-400">Owner&apos;s copy</div>}
              </td>
              <td className="px-3 py-2 text-slate-600 max-w-xs break-words">{row.subject || "—"}</td>
              <td className="px-3 py-2 font-mono text-xs text-slate-600">{row.order?.ref ? `#${row.order.ref}` : "—"}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[row.status] || ""}`}>
                  {STATUS_LABELS[row.status] || row.status}
                </span>
              </td>
              <td className="px-3 py-2 text-xs text-slate-600 break-words">{reasonText(row) || "—"}</td>
            </tr>
          ))}
          {!loading && rows.length === 0 && (
            <tr>
              <td colSpan={columns} className="px-3 py-6 text-center text-slate-500">
                {emptyText}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default MailLogTable;

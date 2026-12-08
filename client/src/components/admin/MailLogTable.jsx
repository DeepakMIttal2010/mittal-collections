import { useState } from "react";
import { Link } from "react-router-dom";

import { STATUS_LABELS, STATUS_STYLES, formatIst, mailTypeLabel, reasonText } from "../../utils/mailLogLabels";
import { hasWhatsappDraft, whatsappLinkForRow, whatsappOffReason } from "../../utils/whatsappMessages";

const LANGUAGE_CHOICES = [
  { value: "hi", label: "हिं" },
  { value: "en", label: "EN" },
];

// One table for the Communication History page and the customer's own page.
// Read-only: it only shows rows the server sent. The WhatsApp link only opens
// WhatsApp with a ready message; the admin reads it and presses Send there.
function MailLogTable({ rows, loading, showCustomer = true, emptyText = "No emails for these filters." }) {
  const columns = showCustomer ? 8 : 7;
  // null = every row's message starts in that customer's own language.
  const [language, setLanguage] = useState(null);
  const anyWhatsapp = rows.some(hasWhatsappDraft);

  return (
    <>
      {anyWhatsapp && (
        <div className="flex flex-wrap items-center gap-2 mb-2 text-xs text-slate-500">
          <span>WhatsApp message language:</span>
          <div role="group" aria-label="WhatsApp message language" className="inline-flex rounded-lg border border-slate-300 overflow-hidden">
            {LANGUAGE_CHOICES.map((choice) => (
              <button
                key={choice.value}
                type="button"
                aria-pressed={language === choice.value}
                onClick={() => setLanguage(choice.value)}
                className={`px-3 py-1 text-sm ${language === choice.value ? "bg-emerald-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
              >
                {choice.label}
              </button>
            ))}
          </div>
          <span>Each message starts in the customer&apos;s own language.</span>
        </div>
      )}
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
              <th className="px-3 py-2">WhatsApp</th>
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
                <td className="px-3 py-2 whitespace-nowrap">
                  {hasWhatsappDraft(row) ? (
                    <a
                      href={whatsappLinkForRow(row, language)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block rounded bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      WhatsApp
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled
                      title={whatsappOffReason(row)}
                      className="inline-block rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-400 cursor-not-allowed"
                    >
                      WhatsApp
                    </button>
                  )}
                </td>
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
    </>
  );
}

export default MailLogTable;

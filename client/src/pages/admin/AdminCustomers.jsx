import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FaSort, FaSortUp, FaSortDown } from "react-icons/fa";

import {
  getAllCustomers,
  toggleBlockCustomer,
  deleteCustomer,
} from "../../services/adminCustomerService";
import { getCurrentAdminUser } from "../../services/authService";
import { filterCustomers, hadCancelledOrder } from "../../utils/customerFilters";
import { hasCustomerWhatsapp, whatsappLinkForCustomer, outreachOffReason } from "../../utils/whatsappMessages";

function AdminCustomers() {
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState("");
  const [noPurchase, setNoPurchase] = useState(false);
  const [validMobile, setValidMobile] = useState(false);
  // The WhatsApp link and the "Valid mobile" filter are for the Full Admin
  // only (the server sends the number to no one else).
  const adminUser = getCurrentAdminUser();
  const isFullAdmin = adminUser?.role === "admin" && !adminUser?.adminRole;
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState("desc");

  const loadCustomers = async () => {
    setLoading(true);

    const response = await getAllCustomers({ sortBy, sortOrder });

    if (response.success) {
      setCustomers(response.customers);
    }

    setLoading(false);
  };

  useEffect(() => {
    loadCustomers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortBy, sortOrder]);

  // (a customer with no mobile, such as a Google sign-up, is never a reason
  // for the search to fail)
  const filteredCustomers = useMemo(
    () => filterCustomers(customers, { search, noPurchase, validMobile: isFullAdmin && validMobile }),
    [customers, search, noPurchase, validMobile, isFullAdmin],
  );

  const toggleSort = (field) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortOrder("asc");
    }
  };

  const renderSortIcon = (field) => {
    if (sortBy !== field)
      return <FaSort className="inline text-slate-300 ml-1" />;
    return sortOrder === "asc" ? (
      <FaSortUp className="inline text-slate-700 ml-1" />
    ) : (
      <FaSortDown className="inline text-slate-700 ml-1" />
    );
  };

  const handleToggleBlock = async (id) => {
    setUpdatingId(id);

    const response = await toggleBlockCustomer(id);

    if (response.success) {
      setCustomers((prev) =>
        prev.map((c) =>
          c._id === id ? { ...c, isBlocked: response.isBlocked } : c,
        ),
      );
    } else {
      alert(response.message || "Unable to update customer status");
    }

    setUpdatingId(null);
  };

  const handleDelete = async (id) => {
    const confirmDelete = window.confirm(
      "Are you sure you want to delete this customer? This cannot be undone.",
    );

    if (!confirmDelete) return;

    const response = await deleteCustomer(id);

    if (response.success) {
      loadCustomers();
    } else {
      alert(response.message);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-500">
        Loading Customers...
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-slate-800">
          Manage Customers
        </h2>
      </div>

      <div className="mb-6">
        <input
          type="text"
          placeholder="Search by name, email or mobile..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-md border border-slate-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={noPurchase}
              onChange={(e) => setNoPurchase(e.target.checked)}
            />
            No purchase yet
          </label>
          {isFullAdmin && (
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={validMobile}
                onChange={(e) => setValidMobile(e.target.checked)}
              />
              Valid mobile
            </label>
          )}
        </div>
      </div>

      {filteredCustomers.length === 0 ? (
        <div className="text-center text-slate-500 py-12 bg-white rounded-lg border border-slate-200">
          No Customers Found
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Name</th>
                  <th className="text-left px-4 py-3 font-semibold">
                    Contact
                  </th>
                  <th
                    className="text-left px-4 py-3 font-semibold cursor-pointer select-none hover:text-slate-900"
                    onClick={() => toggleSort("createdAt")}
                  >
                    Joined
                    {renderSortIcon("createdAt")}
                  </th>
                  <th className="text-center px-4 py-3 font-semibold">
                    Orders
                  </th>
                  <th className="text-right px-4 py-3 font-semibold">
                    Total Spent
                  </th>
                  <th className="text-center px-4 py-3 font-semibold">
                    Status
                  </th>
                  {isFullAdmin && (
                    <th className="text-center px-4 py-3 font-semibold">
                      WhatsApp
                    </th>
                  )}
                  <th className="text-center px-4 py-3 font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((customer) => (
                  <tr key={customer._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link
                        to={`/admin/customers/${customer._id}`}
                        className="font-medium text-blue-600 hover:underline"
                      >
                        {customer.name}
                      </Link>
                      {hadCancelledOrder(customer) && (
                        <div className="mt-1">
                          <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full">
                            Had a cancelled order
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-slate-600">
                      <div>{customer.email}</div>
                      <div className="text-xs text-slate-400">
                        {customer.mobile}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      {new Date(customer.createdAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </td>

                    <td className="px-4 py-3 text-center text-slate-700">
                      {customer.totalOrders}
                    </td>

                    <td className="px-4 py-3 text-right font-medium text-slate-800">
                      ₹{customer.totalSpent}
                    </td>

                    <td className="px-4 py-3 text-center">
                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                          customer.isBlocked
                            ? "bg-red-100 text-red-700"
                            : "bg-green-100 text-green-700"
                        }`}
                      >
                        {customer.isBlocked ? "Blocked" : "Active"}
                      </span>
                    </td>

                    {isFullAdmin && (
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {hasCustomerWhatsapp(customer) ? (
                          <a
                            href={whatsappLinkForCustomer(customer)}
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
                            title={outreachOffReason("customer", customer)}
                            className="inline-block rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-400 cursor-not-allowed"
                          >
                            WhatsApp
                          </button>
                        )}
                      </td>
                    )}

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => handleToggleBlock(customer._id)}
                          disabled={updatingId === customer._id}
                          className={`text-xs font-medium px-3 py-1.5 rounded-lg transition-colors disabled:opacity-60 ${
                            customer.isBlocked
                              ? "bg-green-600 hover:bg-green-700 text-white"
                              : "bg-amber-500 hover:bg-amber-600 text-white"
                          }`}
                        >
                          {customer.isBlocked ? "Unblock" : "Block"}
                        </button>

                        <button
                          onClick={() => handleDelete(customer._id)}
                          className="text-xs font-medium px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminCustomers;

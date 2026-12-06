import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";

import {
  getCustomerById,
  toggleBlockCustomer,
  adjustLoyaltyPoints,
} from "../../services/adminCustomerService";
import SitePathLink from "../../components/admin/SitePathLink";
import CustomerCommunicationHistory from "../../components/admin/CustomerCommunicationHistory";
import { getCurrentAdminUser } from "../../services/authService";

const STATUS_COLORS = {
  Pending: "bg-slate-100 text-slate-700",
  Processing: "bg-blue-100 text-blue-700",
  Shipped: "bg-amber-100 text-amber-700",
  Delivered: "bg-green-100 text-green-700",
  Cancelled: "bg-red-100 text-red-700",
};

const LOYALTY_TYPE_LABELS = {
  earned: "Earned",
  redeemed: "Redeemed",
  refunded: "Refunded",
  clawback: "Clawback",
  referral_bonus: "Referral Bonus",
  admin_adjustment: "Manual Adjustment",
  expired: "Expired",
};

function CustomerDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [customer, setCustomer] = useState(null);
  const [orders, setOrders] = useState([]);
  const [totalOrders, setTotalOrders] = useState(0);
  const [totalSpent, setTotalSpent] = useState(0);
  const [loyaltyTransactions, setLoyaltyTransactions] = useState([]);
  const [loyaltySummary, setLoyaltySummary] = useState(null);
  const [wishlistItems, setWishlistItems] = useState([]);
  const [cartItems, setCartItems] = useState([]);
  const [recentVisits, setRecentVisits] = useState([]);
  const [viewedAnyProduct, setViewedAnyProduct] = useState(false);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  const [adjustPoints, setAdjustPoints] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [adjustError, setAdjustError] = useState("");

  const loadCustomer = async () => {
    setLoading(true);

    const response = await getCustomerById(id);

    if (response.success) {
      setCustomer(response.customer);
      setOrders(response.orders);
      setTotalOrders(response.totalOrders);
      setTotalSpent(response.totalSpent);
      setLoyaltyTransactions(response.loyaltyTransactions || []);
      setLoyaltySummary(response.loyaltySummary || null);
      setWishlistItems(response.wishlistItems || []);
      setCartItems(response.cartItems || []);
      setRecentVisits(response.recentVisits || []);
      setViewedAnyProduct(response.viewedAnyProduct || false);
    } else {
      alert(response.message || "Unable to load customer");
      navigate("/admin/customers");
    }

    setLoading(false);
  };

  useEffect(() => {
    loadCustomer();
  }, [id]);

  const handleToggleBlock = async () => {
    setUpdating(true);

    const response = await toggleBlockCustomer(id);

    if (response.success) {
      setCustomer((prev) => ({ ...prev, isBlocked: response.isBlocked }));
    } else {
      alert(response.message || "Unable to update status");
    }

    setUpdating(false);
  };

  const handleAdjustPoints = async (e) => {
    e.preventDefault();
    setAdjustError("");

    const pointsNum = Number(adjustPoints);

    if (!Number.isInteger(pointsNum) || pointsNum === 0) {
      setAdjustError("Enter a non-zero whole number (use a minus sign to deduct).");
      return;
    }

    if (!adjustReason.trim()) {
      setAdjustError("A reason is required.");
      return;
    }

    setAdjustSaving(true);

    const response = await adjustLoyaltyPoints(id, {
      points: pointsNum,
      reason: adjustReason.trim(),
    });

    if (response.success) {
      setCustomer((prev) => ({ ...prev, loyaltyPoints: response.loyaltyPoints }));
      setLoyaltyTransactions((prev) => [response.transaction, ...prev]);
      setAdjustPoints("");
      setAdjustReason("");
    } else {
      setAdjustError(response.message || "Unable to adjust points");
    }

    setAdjustSaving(false);
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-500">
        Loading Customer...
      </div>
    );
  }

  if (!customer) return null;

  // Communication History is for the Full Admin only (the server refuses
  // restricted staff too).
  const adminUser = getCurrentAdminUser();
  const isFullAdmin = adminUser?.role === "admin" && !adminUser?.adminRole;

  return (
    <div className="p-6">
      <Link
        to="/admin/customers"
        className="text-sm text-blue-600 hover:underline mb-4 inline-block"
      >
        &larr; Back to Customers
      </Link>

      {/* Customer Info Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-800">
              {customer.name}
            </h2>
            <p className="text-slate-500">{customer.email}</p>
            <p className="text-slate-500">{customer.mobile}</p>
            <p className="text-xs text-slate-400 mt-1">
              Joined{" "}
              {new Date(customer.createdAt).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`text-xs font-semibold px-3 py-1.5 rounded-full ${
                customer.isBlocked
                  ? "bg-red-100 text-red-700"
                  : "bg-green-100 text-green-700"
              }`}
            >
              {customer.isBlocked ? "Blocked" : "Active"}
            </span>

            <button
              onClick={handleToggleBlock}
              disabled={updating}
              className={`text-sm font-medium px-4 py-2 rounded-lg transition-colors disabled:opacity-60 ${
                customer.isBlocked
                  ? "bg-green-600 hover:bg-green-700 text-white"
                  : "bg-amber-500 hover:bg-amber-600 text-white"
              }`}
            >
              {customer.isBlocked ? "Unblock Customer" : "Block Customer"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 mt-6 pt-6 border-t border-slate-100">
          <div>
            <p className="text-sm text-slate-500">Total Orders</p>
            <p className="text-xl font-bold text-slate-800">{totalOrders}</p>
          </div>
          <div>
            <p className="text-sm text-slate-500">Total Spent</p>
            <p className="text-xl font-bold text-slate-800">
              ₹{totalSpent}
            </p>
          </div>
        </div>
      </div>

      {/* Loyalty Points */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-800">
              Loyalty Points
            </h3>
            <p className="text-sm text-slate-500">
              Current balance:{" "}
              <span className="font-bold text-slate-800">
                {customer.loyaltyPoints || 0} pts
              </span>
            </p>
            {loyaltySummary && (
              <p className="text-xs text-slate-500 mt-1">
                Available now: {loyaltySummary.available} · Pending (return window):{" "}
                {loyaltySummary.pendingTotal}
                {loyaltySummary.owed > 0 && <> · Owed: {loyaltySummary.owed}</>}
                {loyaltySummary.legacyUnbatched > 0 && (
                  <> · Not yet split into batches: {loyaltySummary.legacyUnbatched}</>
                )}
                {loyaltySummary.nextExpiry && (
                  <>
                    {" "}· Next expiry: {loyaltySummary.nextExpiry.points} pts on{" "}
                    {new Date(loyaltySummary.nextExpiry.expiresAt).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      timeZone: "Asia/Kolkata",
                    })}
                  </>
                )}
              </p>
            )}
          </div>
        </div>

        <form
          onSubmit={handleAdjustPoints}
          className="flex flex-col sm:flex-row gap-3 sm:items-start border-t border-slate-100 pt-4"
        >
          <input
            type="number"
            placeholder="e.g. 100 or -50"
            value={adjustPoints}
            onChange={(e) => setAdjustPoints(e.target.value)}
            className="w-full sm:w-40 border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Reason (required)"
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            className="w-full sm:flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={adjustSaving}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg disabled:opacity-60 whitespace-nowrap"
          >
            {adjustSaving ? "Saving..." : "Apply Adjustment"}
          </button>
        </form>
        {adjustError && (
          <p className="text-sm text-red-600 mt-2">{adjustError}</p>
        )}

        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold text-slate-500 uppercase mb-3">
            Transaction History
          </p>

          {loyaltyTransactions.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">
              No loyalty transactions yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-400 border-b border-slate-100">
                    <th className="py-2 pr-4 font-medium">Date</th>
                    <th className="py-2 pr-4 font-medium">Type</th>
                    <th className="py-2 pr-4 font-medium">Points</th>
                    <th className="py-2 pr-4 font-medium">Balance After</th>
                    <th className="py-2 font-medium">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {loyaltyTransactions.map((txn) => (
                    <tr key={txn._id} className="border-b border-slate-50">
                      <td className="py-2 pr-4 whitespace-nowrap text-slate-600">
                        {new Date(txn.createdAt).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap text-slate-600">
                        {LOYALTY_TYPE_LABELS[txn.type] || txn.type}
                      </td>
                      <td
                        className={`py-2 pr-4 font-semibold whitespace-nowrap ${
                          txn.points >= 0 ? "text-green-600" : "text-red-600"
                        }`}
                      >
                        {txn.points >= 0 ? "+" : ""}
                        {txn.points}
                      </td>
                      <td className="py-2 pr-4 text-slate-600">
                        {txn.balanceAfter}
                      </td>
                      <td className="py-2 text-slate-500">
                        {txn.description || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Browsing Activity */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-slate-800">
            Browsing Activity
          </h3>
          <span
            className={`text-xs font-semibold px-3 py-1 rounded-full ${
              viewedAnyProduct
                ? "bg-green-100 text-green-700"
                : "bg-slate-100 text-slate-500"
            }`}
          >
            {viewedAnyProduct ? "Viewed a product page" : "No product views recorded"}
          </span>
        </div>

        <p className="text-xs text-slate-400 mb-3">
          Only visits made while logged in are shown here — anything from
          before this tracking existed, or from a session while logged out,
          won't appear.
        </p>

        {recentVisits.length === 0 ? (
          <p className="text-sm text-slate-400 py-4 text-center">
            No visits recorded yet.
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-400 border-b border-slate-100">
                  <th className="py-2 pr-4 font-medium">Page</th>
                  <th className="py-2 pr-4 font-medium">Device</th>
                  <th className="py-2 font-medium">When</th>
                </tr>
              </thead>
              <tbody>
                {recentVisits.map((visit, i) => (
                  <tr key={i} className="border-b border-slate-50">
                    <td className="py-2 pr-4 text-slate-600 font-mono text-xs truncate max-w-xs">
                      <SitePathLink path={visit.path} />
                    </td>
                    <td className="py-2 pr-4 text-slate-500">{visit.device}</td>
                    <td className="py-2 text-slate-500 whitespace-nowrap">
                      {new Date(visit.createdAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Wishlist & Cart */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-lg font-semibold text-slate-800 mb-4">
            Wishlist ({wishlistItems.length})
          </h3>
          {wishlistItems.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">
              Nothing wishlisted right now.
            </p>
          ) : (
            <ul className="space-y-2 max-h-56 overflow-y-auto">
              {wishlistItems.map((item) => (
                <li
                  key={item._id}
                  className="flex items-center justify-between text-sm border-b border-slate-50 pb-2 last:border-b-0"
                >
                  <span className="text-slate-700 truncate pr-2">
                    {item.product?.name || "Deleted product"}
                  </span>
                  <span className="text-xs text-slate-400 whitespace-nowrap">
                    {new Date(item.createdAt).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-lg font-semibold text-slate-800 mb-4">
            In Cart ({cartItems.length})
          </h3>
          {cartItems.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">
              Cart is empty.
            </p>
          ) : (
            <ul className="space-y-2 max-h-56 overflow-y-auto">
              {cartItems.map((item, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between text-sm border-b border-slate-50 pb-2 last:border-b-0"
                >
                  <span className="text-slate-700 truncate pr-2">
                    {item.name} × {item.quantity}
                  </span>
                  <span className="text-xs text-slate-400 whitespace-nowrap">
                    ₹{item.price}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Order History */}
      <h3 className="text-lg font-semibold text-slate-800 mb-3">
        Order History
      </h3>

      {orders.length === 0 ? (
        <div className="text-center text-slate-500 py-10 bg-white rounded-lg border border-slate-200">
          No Orders Yet
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div
              key={order._id}
              className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <p className="text-xs text-slate-400 font-mono">
                  #{order._id}
                </p>
                <p className="text-sm text-slate-600">
                  {new Date(order.createdAt).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
              </div>

              <div className="font-bold text-slate-900">
                ₹{order.totalPrice}
              </div>

              <span
                className={`text-xs font-semibold px-3 py-1 rounded-full w-fit ${
                  STATUS_COLORS[order.orderStatus] ||
                  "bg-slate-100 text-slate-700"
                }`}
              >
                {order.orderStatus}
              </span>
            </div>
          ))}
        </div>
      )}

      {isFullAdmin && <CustomerCommunicationHistory customerId={customer._id} customerEmail={customer.email} />}
    </div>
  );
}

export default CustomerDetails;

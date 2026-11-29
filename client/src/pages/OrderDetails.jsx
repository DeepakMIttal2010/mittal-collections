import { imgUrl } from "../services/api";
import { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";

import { getOrderById } from "../services/orderService";
import { resumeOrderPayment } from "../utils/razorpay";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { localizeSize } from "../utils/localizeSize";
import OrderStatusTimeline from "../components/OrderStatusTimeline";
import DeliveryFeedbackCard from "../components/DeliveryFeedbackCard";
import { handleImageError } from "../utils/imageFallback";
import { dateLocale } from "../utils/dateLocale";
import { getSiteSettings } from "../services/settingsService";
import { toWhatsAppNumber } from "../utils/whatsapp";
import { refundStatusText } from "../utils/refundStatus";

const STATUS_COLORS = {
  Pending: "bg-slate-100 text-slate-700",
  Processing: "bg-blue-100 text-blue-700",
  Shipped: "bg-amber-100 text-amber-700",
  Delivered: "bg-green-100 text-green-700",
  Cancelled: "bg-red-100 text-red-700",
};

function getStatusLabel(t, status) {
  return {
    Pending: t("Pending", "लंबित"),
    Processing: t("Processing", "प्रोसेसिंग"),
    Shipped: t("Shipped", "शिप किया गया"),
    Delivered: t("Delivered", "डिलीवर हो गया"),
    Cancelled: t("Cancelled", "रद्द"),
  }[status] || status;
}

function OrderDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isLoggedIn, user } = useAuth();
  const { t, language } = useLanguage();

  const [order, setOrder] = useState(null);
  const [feedbackInfo, setFeedbackInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [supportPhone, setSupportPhone] = useState("");

  useEffect(() => {
    getSiteSettings().then((response) => {
      if (response?.success && response.settings?.phone) {
        setSupportPhone(response.settings.phone);
      }
    });
  }, []);

  const load = async () => {
    setLoading(true);

    const response = await getOrderById(id);

    if (response?.success) {
      setOrder(response.order);
      setFeedbackInfo(response.deliveryFeedbackInfo || null);
    }

    setLoading(false);
  };

  // A successful answer comes back with the saved feedback; anything else
  // (already answered elsewhere, window closed) reloads the order instead.
  const handleFeedbackSaved = (deliveryFeedback, info) => {
    if (deliveryFeedback && info) {
      setOrder((current) => ({ ...current, deliveryFeedback }));
      setFeedbackInfo(info);
    } else {
      load();
    }
  };

  useEffect(() => {
    if (!isLoggedIn) {
      navigate(`/login?redirect=/my-orders/${id}`);
      return;
    }

    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isLoggedIn, navigate]);

  const handlePayNow = () => {
    setPaying(true);

    resumeOrderPayment({
      orderId: id,
      user,
      t,
      onSuccess: () => {
        toast.success(
          t("Payment successful — order placed 🎉", "पेमेंट सफल — ऑर्डर हो गया 🎉"),
        );
        setPaying(false);
        load();
      },
      onFailure: (message) => {
        toast.error(message);
        setPaying(false);
      },
      onPending: (message) => {
        toast.info(message);
        setPaying(false);
        load();
      },
      onDismiss: () => {
        setPaying(false);
      },
    });
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center text-slate-500">
        {t("Loading order...", "ऑर्डर लोड हो रहा है...")}
      </div>
    );
  }

  if (!order) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center">
        <h2 className="text-xl font-semibold text-slate-800 mb-4">
          {t("Order not found", "ऑर्डर नहीं मिला")}
        </h2>
        <Link to="/my-orders" className="text-blue-700 hover:underline">
          {t("Back to your orders", "अपने ऑर्डर पर वापस जाएं")}
        </Link>
      </div>
    );
  }

  const itemsSubtotal = order.orderItems.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <div className="text-sm mb-2">
        <Link to="/account" className="text-blue-700 hover:underline">
          {t("Your Account", "आपका खाता")}
        </Link>
        <span className="text-slate-400 mx-2">›</span>
        <Link to="/my-orders" className="text-blue-700 hover:underline">
          {t("Your Orders", "आपके ऑर्डर")}
        </Link>
        <span className="text-slate-400 mx-2">›</span>
        <span className="text-amber-600 font-medium">{t("Order Details", "ऑर्डर विवरण")}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {t("Order #", "ऑर्डर #")}{order._id.slice(-8).toUpperCase()}
          </h1>
          <p className="text-sm text-slate-500">
            {t("Placed on ", "दिनांक ")}
            {new Date(order.createdAt).toLocaleDateString(dateLocale(language), {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
        <span
          className={`text-sm font-semibold px-3.5 py-1.5 rounded-full ${
            STATUS_COLORS[order.orderStatus] || "bg-slate-100 text-slate-700"
          }`}
        >
          {getStatusLabel(t, order.orderStatus)}
        </span>
      </div>

      <div className="border border-slate-200 rounded-xl bg-white p-5 mb-6">
        <h2 className="font-semibold text-slate-800 mb-4">{t("Order Status", "ऑर्डर स्टेटस")}</h2>
        <OrderStatusTimeline order={order} />
      </div>

      <DeliveryFeedbackCard
        orderId={order._id}
        feedback={order.deliveryFeedback}
        info={feedbackInfo}
        onSaved={handleFeedbackSaved}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: items + address */}
        <div className="lg:col-span-2 space-y-6">
          <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
            <h2 className="font-semibold text-slate-800 px-5 py-4 border-b border-slate-100">
              {t("Items", "आइटम")}
            </h2>
            <div className="divide-y divide-slate-100">
              {order.orderItems.map((item, index) => (
                <div
                  key={index}
                  className="flex items-center gap-4 px-5 py-4"
                >
                  {item.image && (
                    <img
                      src={imgUrl(item.image, "w_150,q_auto,f_auto")}
                      alt={item.name}
                      className="w-16 h-16 object-cover rounded-lg shrink-0"
                      onError={handleImageError}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-800 truncate">
                      {item.name}
                    </p>
                    {item.size && (
                      <p className="text-xs text-slate-400">
                        {t("Size", "साइज़")}: {localizeSize(item.size, language === "hi")}
                      </p>
                    )}
                    <p className="text-sm text-slate-500">
                      ₹{item.price} × {item.quantity}
                    </p>
                  </div>
                  <p className="font-semibold text-slate-800 shrink-0">
                    ₹{item.price * item.quantity}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl bg-white p-5">
            <h2 className="font-semibold text-slate-800 mb-3">
              {t("Delivery Address", "डिलीवरी पता")}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {order.shippingAddress.fullName}
              <br />
              {order.shippingAddress.address}, {order.shippingAddress.city},{" "}
              {order.shippingAddress.state} {order.shippingAddress.pincode}
              <br />
              {t("Phone: ", "फ़ोन: ")}{order.shippingAddress.mobile}
            </p>
          </div>

          <div className="border border-slate-200 rounded-xl bg-white p-5 mt-6">
            <h2 className="font-semibold text-slate-800 mb-1">
              {t("Need help with this order?", "इस ऑर्डर में मदद चाहिए?")}
            </h2>
            <p className="text-sm text-slate-600 mb-3">
              {t(
                "Questions about delivery, changes, cancellation or returns - message us and we will help.",
                "डिलीवरी, बदलाव, कैंसिलेशन या रिटर्न के बारे में हमें मैसेज करें, हम मदद करेंगे।",
              )}
            </p>
            <div className="flex flex-wrap gap-3">
              {supportPhone && (
                <a
                  href={`https://wa.me/${toWhatsAppNumber(supportPhone)}?text=${encodeURIComponent(
                    t(
                      `Hi, I need help with my order #${order._id.slice(-8).toUpperCase()}.`,
                      `नमस्ते, मुझे मेरे ऑर्डर #${order._id.slice(-8).toUpperCase()} में मदद चाहिए।`,
                    ),
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center bg-[#25D366] hover:bg-[#1ebe5a] text-white text-sm font-semibold rounded-full px-5 py-2.5 transition-colors"
                >
                  {t("Chat on WhatsApp", "WhatsApp पर चैट करें")}
                </a>
              )}
              <Link
                to="/contact"
                className="inline-flex items-center border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold rounded-full px-5 py-2.5 transition-colors"
              >
                {t("Contact us", "संपर्क करें")}
              </Link>
            </div>
          </div>
        </div>

        {/* Right: summary */}
        <div>
          <div className="border border-slate-200 rounded-xl p-5 bg-white sticky top-4">
            <h2 className="font-semibold text-slate-800 mb-4">
              {t("Order Summary", "ऑर्डर सारांश")}
            </h2>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{t("Items:", "आइटम:")}</span>
                <span>₹{itemsSubtotal}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>{t("Delivery*:", "डिलीवरी*:")}</span>
                <span>
                  {!order.deliveryFee ? t("FREE", "फ्री") : `₹${order.deliveryFee}`}
                </span>
              </div>
              {order.codCharge > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>{t("COD charge:", "COD शुल्क:")}</span>
                  <span>₹{order.codCharge}</span>
                </div>
              )}
              {order.discountAmount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>
                    {t("Discount", "छूट")}{order.couponCode ? ` (${order.couponCode})` : ""}
                    :
                  </span>
                  <span>-₹{order.discountAmount}</span>
                </div>
              )}
              {order.bundleDiscountAmount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>
                    {t(
                      `Bundle discount (${order.bundleDiscountPercent}%)*:`,
                      `बंडल छूट (${order.bundleDiscountPercent}%)*:`,
                    )}
                  </span>
                  <span>-₹{order.bundleDiscountAmount}</span>
                </div>
              )}
              {order.bundleDiscountAmount > 0 &&
                order.bundleDiscountCategories?.length === 2 && (
                  <p className="text-xs text-slate-400">
                    {t("*Applied because your order included both ", "*लागू क्योंकि आपके ऑर्डर में दोनों शामिल थे ")}
                    {order.bundleDiscountCategories[0]} {t("and", "और")}{" "}
                    {order.bundleDiscountCategories[1]}.
                  </p>
                )}
              {order.pointsDiscount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>{t(`Points redeemed (${order.pointsRedeemed}):`, `पॉइंट्स रिडीम किए (${order.pointsRedeemed}):`)}</span>
                  <span>-₹{order.pointsDiscount}</span>
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 mt-3 pt-3 flex justify-between">
              <span className="font-bold text-slate-900">{t("Order Total:", "ऑर्डर कुल:")}</span>
              <span className="font-bold text-slate-900">
                ₹{order.totalPrice}
              </span>
            </div>

            <p className="text-xs text-slate-400 mt-2">
              {t(
                "*Delivery fee depends on the address and order value at the time of purchase.",
                "*डिलीवरी शुल्क खरीदारी के समय पते और ऑर्डर वैल्यू पर निर्भर करता है।",
              )}
            </p>

            <div className="border-t border-slate-100 mt-4 pt-4 text-sm text-slate-600 space-y-1">
              <p>{t("Payment: ", "भुगतान: ")}{order.paymentMethod}</p>
              <p>{order.isPaid ? t("Paid", "भुगतान हो गया") : t("Not yet paid", "अभी भुगतान नहीं हुआ")}</p>
              {/* A cancelled order paid online: where its refund stands (OR-08). */}
              {refundStatusText(t, order) && (
                <p data-testid="refund-status" className="text-slate-700">{refundStatusText(t, order)}</p>
              )}

              {/* No receipt for a cancelled order (see utils/orderReceipt.js). */}
              {order.orderStatus !== "Cancelled" && (
                <Link
                  to={`/my-orders/${order._id}/receipt`}
                  className="inline-block mt-2 text-sm font-medium text-blue-700 hover:underline"
                >
                  {t("View / Print receipt", "रसीद देखें / प्रिंट करें")}
                </Link>
              )}

              {order.paymentMethod === "Razorpay" &&
                !order.isPaid &&
                order.orderStatus === "Pending" && (
                  <button
                    type="button"
                    disabled={paying}
                    onClick={handlePayNow}
                    className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white text-sm font-semibold rounded-full py-2.5 mt-2 transition-colors"
                  >
                    {paying
                      ? t("Processing...", "प्रोसेस हो रहा है...")
                      : t("Pay Now", "अभी भुगतान करें")}
                  </button>
                )}

              {order.orderStatus !== "Cancelled" &&
                order.pointsEarned - (order.pointsClawedBack || 0) > 0 && (
                  <p className="text-amber-600">
                    {order.pointsCredited || !order.pointsAvailableAt
                      ? t(
                          `You earned ${order.pointsEarned - (order.pointsClawedBack || 0)} loyalty points on this order`,
                          `इस ऑर्डर पर आपको ${order.pointsEarned - (order.pointsClawedBack || 0)} लॉयल्टी पॉइंट्स मिले`,
                        )
                      : t(
                          `${order.pointsEarned - (order.pointsClawedBack || 0)} loyalty points pending — usable from ${new Date(order.pointsAvailableAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}, after the return window`,
                          `${order.pointsEarned - (order.pointsClawedBack || 0)} लॉयल्टी पॉइंट्स पेंडिंग — रिटर्न अवधि के बाद ${new Date(order.pointsAvailableAt).toLocaleDateString("hi-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })} से इस्तेमाल योग्य`,
                        )}
                  </p>
                )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default OrderDetails;

// OR-08 (wording final 2026-11-29): where the refund of a cancelled order
// paid online stands, for My Orders and the order page. null for any other
// order (COD or unpaid cancellations have no money to give back).
const formatRupees = (amount) => `₹${Number.isInteger(amount) ? amount : Number(amount).toFixed(2)}`;

export const isRefundDue = (order) => order?.orderStatus === "Cancelled" && order?.isPaid === true;

export const refundStatusText = (t, order) => {
  if (!isRefundDue(order)) return null;
  if (order.refundInitiatedAt && typeof order.refundAmount === "number") {
    const amount = formatRupees(order.refundAmount);
    return t(
      `Refund initiated · ${amount} · to your original payment method, usually credited within 5–7 business days.`,
      `रिफंड शुरू कर दिया गया है · ${amount} · मूल भुगतान माध्यम में, आमतौर पर 5–7 कार्यदिवसों में।`,
    );
  }
  return t(
    "Refund will be initiated within 1–2 days. You'll see the exact amount here once it's initiated.",
    "रिफंड 1–2 दिनों के भीतर शुरू किया जाएगा। रिफंड शुरू होने के बाद उसकी सही राशि यहाँ दिखेगी।",
  );
};

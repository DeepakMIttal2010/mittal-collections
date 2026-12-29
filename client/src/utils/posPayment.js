// Shared by the POS cart and the POS sales list.

// "Credit" is udhaar: goods handed over, money still to come in.
export const POS_PAYMENT_METHODS = ["Cash", "UPI", "Card", "Credit"];
export const POS_RECEIPT_METHODS = ["Cash", "UPI", "Card"];

export const paymentLabel = (method) => (method === "Credit" ? "Credit (Udhaar)" : method);

// Today in India, as YYYY-MM-DD, whatever the device's own timezone.
export const istToday = () =>
  new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Same rule as the server: udhaar needs someone to collect it from.
export const creditCustomerError = (method, name, mobile) =>
  method === "Credit" && (!name?.trim() || !/^[6-9]\d{9}$/.test(mobile || ""))
    ? "Credit (udhaar) needs the customer's name and 10-digit mobile number"
    : "";

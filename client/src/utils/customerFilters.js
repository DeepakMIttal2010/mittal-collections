// Customers page filters (WhatsApp outreach, owner-approved design v2,
// 2026-12-09). Pure functions, so they can be tested without the page.

const text = (value) => String(value ?? "").toLowerCase();

// search: name, email or mobile, case-insensitive. A customer with no mobile
// (a Google sign-up), no email or no name is never a reason to fail.
// noPurchase: no order that is not cancelled (activeOrders is 0); a server
//   answer without activeOrders is not guessed at.
// validMobile: the server gave this customer a WhatsApp-ready number.
export const filterCustomers = (customers = [], { search = "", noPurchase = false, validMobile = false } = {}) => {
  const q = text(search);
  return customers.filter((customer) => {
    if (q && !(text(customer.name).includes(q) || text(customer.email).includes(q) || text(customer.mobile).includes(q))) return false;
    if (noPurchase && customer.activeOrders !== 0) return false;
    if (validMobile && !customer.whatsapp) return false;
    return true;
  });
};

export const hadCancelledOrder = (customer) => Number(customer?.cancelledOrders) > 0;

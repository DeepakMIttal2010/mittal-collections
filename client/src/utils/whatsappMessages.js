// WhatsApp click-to-chat (owner-approved design 2026-12-07). The admin clicks
// a button next to an email; WhatsApp opens with a ready, editable message and
// the admin presses Send there. Nothing is ever sent by the site.
//
// Rules for every message: Hindi or English, the customer's name, the shop
// name, the short order reference when the email was about an order; never a
// password, OTP, reset link, token, the customer's email or mobile, or a
// promise of any reward. The only link allowed is the shop's own website.

const SHOP = "Mittal Collections";
const SITE = "https://mittalcollections.com";

// Emails that get a WhatsApp draft. Everything else (otp, password mails,
// admin_* mails, newsletter, other) has no button.
export const WHATSAPP_TYPES = [
  "order_confirmation",
  "order_status",
  "payment_reminder",
  "return_status",
  "review_request",
  "loyalty_expiry",
  "cart_reminder",
  "welcome",
];

const ref = (orderRef, joiner) => (orderRef ? `${joiner}#${orderRef}` : "");

const DRAFTS = {
  hi: {
    greet: (name) => `नमस्ते ${name} जी,`,
    sign: `- ${SHOP}`,
    order_confirmation: ({ orderRef }) => `आपका ऑर्डर${ref(orderRef, " ")} हमें मिल गया है। ${SHOP} से खरीदारी के लिए धन्यवाद।`,
    order_status: ({ orderRef }) => `आपके ऑर्डर${ref(orderRef, " ")} की स्थिति हमने अपडेट की है। कोई सवाल हो तो इसी चैट में बताइए।`,
    payment_reminder: ({ orderRef }) => `आपके ऑर्डर${ref(orderRef, " ")} का पेमेंट हमें अभी दिखाई नहीं दे रहा है। अगर आप ऑर्डर पूरा करना चाहें तो इसी चैट में बताइए, हम मदद करेंगे।`,
    return_status: ({ orderRef }) => `आपके ऑर्डर${ref(orderRef, " ")} की रिटर्न रिक्वेस्ट के बारे में हम आपसे बात करना चाहते हैं। कृपया इसी चैट में जवाब दीजिए।`,
    review_request: ({ orderRef }) => `आपने हाल ही में हमसे खरीदारी की${ref(orderRef, " (ऑर्डर ")}${orderRef ? ")" : ""}। अगर समय हो तो अपना अनुभव बताइए, आपकी राय हमारे लिए ज़रूरी है।`,
    loyalty_expiry: () => `आपके ${SHOP} लॉयल्टी पॉइंट्स जल्द ख़त्म होने वाले हैं। आप अपने अकाउंट में उन्हें देख सकते हैं: ${SITE}`,
    cart_reminder: () => `आपने अपने कार्ट में कुछ सामान रखा था। अगर कोई सवाल हो या मदद चाहिए तो इसी चैट में बताइए: ${SITE}`,
    welcome: () => `${SHOP} में आपका स्वागत है। कोई भी सवाल हो तो इसी चैट में पूछ सकते हैं: ${SITE}`,
  },
  en: {
    greet: (name) => `Hello ${name},`,
    sign: `- ${SHOP}`,
    order_confirmation: ({ orderRef }) => `We have received your order${ref(orderRef, " ")}. Thank you for shopping with ${SHOP}.`,
    order_status: ({ orderRef }) => `There is an update on your order${ref(orderRef, " ")}. If you have any question, just reply here.`,
    payment_reminder: ({ orderRef }) => `We cannot see the payment for your order${ref(orderRef, " ")} yet. If you would like to complete the order, reply here and we will help.`,
    return_status: ({ orderRef }) => `We would like to talk to you about the return request for your order${ref(orderRef, " ")}. Please reply here.`,
    review_request: ({ orderRef }) => `You recently shopped with us${ref(orderRef, " (order ")}${orderRef ? ")" : ""}. If you have a minute, please tell us how it went. Your opinion matters to us.`,
    loyalty_expiry: () => `Your ${SHOP} loyalty points will expire soon. You can see them in your account: ${SITE}`,
    cart_reminder: () => `You left some items in your cart. If you have a question or need help, reply here: ${SITE}`,
    welcome: () => `Welcome to ${SHOP}. If you have any question, you can ask right here: ${SITE}`,
  },
};

const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

export const buildWhatsappMessage = ({ type, language, name, orderRef, items, value } = {}) => {
  if (OUTREACH_TYPES.includes(type)) return buildOutreachMessage({ type, language, name, items, value });
  if (!WHATSAPP_TYPES.includes(type)) return null;
  const pack = language === "hi" ? DRAFTS.hi : DRAFTS.en;
  const who = clean(name) || (language === "hi" ? "ग्राहक" : "Customer");
  const body = pack[type]({ orderRef: clean(orderRef) });
  return `${pack.greet(who)}\n${body}\n${pack.sign}`;
};

// wa.me only opens a chat for "91" + a 6-9 starting 10-digit mobile.
const WA_PHONE = /^91[6-9]\d{9}$/;

export const buildWhatsappLink = (phone, message) => {
  if (typeof phone !== "string" || !WA_PHONE.test(phone)) return null;
  if (typeof message !== "string" || !message) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
};

// A skipped email keeps its button only when there was no address at all:
// then WhatsApp is the only way to reach the customer. An opt-out is
// respected, and "nothing left to ask" / unconfirmed / concurrent skips mean
// there is nothing to follow up on.
export const hasWhatsappDraft = (row) => {
  if (!row || row.audience === "admin") return false;
  if (!WHATSAPP_TYPES.includes(row.type)) return false;
  if (!row.whatsapp || !WA_PHONE.test(row.whatsapp.phone || "")) return false;
  if (row.status === "skipped" && row.reasonCode !== "NO_EMAIL") return false;
  return true;
};

export const whatsappLinkForRow = (row, language) => {
  if (!hasWhatsappDraft(row)) return null;
  const message = buildWhatsappMessage({
    type: row.type,
    language: language || row.whatsapp.language,
    name: row.customer?.name,
    orderRef: row.order?.ref,
  });
  return buildWhatsappLink(row.whatsapp.phone, message);
};

// Why a row has no working button (shown as the disabled button's tooltip).
export const whatsappOffReason = (row) => {
  if (!row || row.audience === "admin") return "Owner's copy: not a customer message";
  if (!WHATSAPP_TYPES.includes(row.type)) return "No WhatsApp message for this kind of email";
  if (!row.whatsapp) return "No valid mobile number for this customer";
  if (row.status === "skipped" && row.reasonCode === "OPTED_OUT") return "Customer turned off reminders";
  if (row.status === "skipped") return "Nothing to follow up on";
  return "WhatsApp is not available for this row";
};

// ---- Outreach: abandoned carts and customers who have not bought yet ----
// (owner-approved design v2, 2026-12-09). Same rules as above, and more:
// NO link of any kind (not /cart, not a product), no reward promise, and the
// never-ordered message says nothing about orders, cancelling or payment.

export const OUTREACH_TYPES = ["abandoned_cart", "never_ordered"];

const rupees = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? `₹${n.toLocaleString("en-IN")}` : "";
};

const cartItemsText = (items, language) => {
  const names = (Array.isArray(items) ? items : []).map((item) => clean(item?.name)).filter(Boolean);
  if (names.length === 0) return "";
  const more = names.length - 1;
  if (more <= 0) return names[0];
  return language === "hi" ? `${names[0]} +${more} और` : `${names[0]} +${more} more`;
};

const OUTREACH_DRAFTS = {
  hi: {
    abandoned_cart: ({ itemsText, value }) =>
      `आपने ${SHOP} पर ${itemsText || "कुछ सामान"} अपने कार्ट में रखा था${value ? ` (${value})` : ""}। कोई सवाल हो या मदद चाहिए तो इसी चैट में बताइए।`,
    never_ordered: () => `आपने ${SHOP} पर अकाउंट बनाया था। कुछ ढूँढ रहे हों या कोई सवाल हो तो इसी चैट में बताइए, हम मदद करेंगे।`,
  },
  en: {
    abandoned_cart: ({ itemsText, value }) =>
      `You left ${itemsText || "some items"} in your cart at ${SHOP}${value ? ` (${value})` : ""}. If you have a question or need help, just reply here.`,
    never_ordered: () => `You created an account with ${SHOP}. If you are looking for something or have a question, just reply here and we will help.`,
  },
};

const buildOutreachMessage = ({ type, language, name, items, value }) => {
  const pack = language === "hi" ? DRAFTS.hi : DRAFTS.en;
  const who = clean(name) || (language === "hi" ? "ग्राहक" : "Customer");
  const body = (language === "hi" ? OUTREACH_DRAFTS.hi : OUTREACH_DRAFTS.en)[type]({
    itemsText: cartItemsText(items, language === "hi" ? "hi" : "en"),
    value: rupees(value),
  });
  return `${pack.greet(who)}\n${body}\n${pack.sign}`;
};

const hasNumber = (row) => Boolean(row && row.whatsapp && WA_PHONE.test(row.whatsapp.phone || ""));

// An abandoned cart: a logged-in customer with a usable number who has not
// turned reminders off. (A cart whose reminder email already went out keeps
// its button: the screen shows that as a badge.)
export const hasCartWhatsapp = (cart) => hasNumber(cart) && !cart.reminderEmailsOptOut;

export const whatsappLinkForCart = (cart, language) => {
  if (!hasCartWhatsapp(cart)) return null;
  const message = buildWhatsappMessage({
    type: "abandoned_cart",
    language: language || cart.whatsapp.language,
    name: cart.name,
    items: cart.items,
    value: cart.value,
  });
  return buildWhatsappLink(cart.whatsapp.phone, message);
};

// A customer with no purchase yet (no order that is not cancelled). A server
// answer without activeOrders is not guessed at.
export const hasCustomerWhatsapp = (customer) => hasNumber(customer) && !customer.reminderEmailsOptOut && customer.activeOrders === 0;

export const whatsappLinkForCustomer = (customer, language) => {
  if (!hasCustomerWhatsapp(customer)) return null;
  const message = buildWhatsappMessage({
    type: "never_ordered",
    language: language || customer.whatsapp.language,
    name: customer.name,
  });
  return buildWhatsappLink(customer.whatsapp.phone, message);
};

// Why a button is off, for its tooltip.
export const outreachOffReason = (kind, row) => {
  if (row?.reminderEmailsOptOut) return "Customer turned off reminders";
  if (kind === "cart") return hasNumber(row) ? "WhatsApp is not available for this cart" : "Guest or no valid mobile number";
  if (!hasNumber(row)) return "No valid mobile number";
  if (row.activeOrders !== 0) return "Already purchased";
  return "WhatsApp is not available for this customer";
};

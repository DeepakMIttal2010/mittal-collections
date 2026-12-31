// GA4 e-commerce event tracking — fires through the gtag() stub already
// set up in index.html. That stub only exists for real traffic (see its
// own comment: skipped on localhost and /admin so dev sessions and the
// site owner's own admin usage don't pollute production analytics), so
// checking `typeof window.gtag === "function"` here is what makes every
// call in this file a no-op in those cases too, without duplicating that
// exclusion logic.
//
// Before this file, GA4 only ever saw automatic page_view hits — there
// was no way to see the actual purchase funnel (view -> cart -> checkout
// -> purchase) or attribute revenue to a session/channel at all. Follows
// GA4's own recommended e-commerce event schema so Google's standard
// e-commerce reports (not just custom exploration) pick these up.
const trackEvent = (eventName, params = {}) => {
  if (typeof window.gtag === "function") {
    window.gtag("event", eventName, params);
  }
};

// Meta Pixel's standard e-commerce events — fired alongside the matching
// GA4 call at the same four funnel steps (view/cart/checkout/purchase) so
// a future retargeting/conversion campaign has a real "viewed but didn't
// buy" audience to build from. Same `typeof window.fbq === "function"`
// no-op guard as trackEvent above, for the same reason: index.html's fbq
// stub is skipped on localhost/admin, so this is a no-op there too.
const trackMetaEvent = (eventName, params = {}) => {
  if (typeof window.fbq === "function") {
    window.fbq("track", eventName, params);
  }
};

// A cart line item's shape (CartContext.jsx) and a raw Product doc
// (ProductDetails.jsx) differ slightly (price vs product.price, no
// `category` populated the same way everywhere) -- this normalizes
// either into a GA4 item object rather than duplicating that mapping at
// every call site.
const toGa4Item = (item, quantity) => ({
  item_id: item.productId || item._id,
  item_name: item.name,
  item_category: item.category?.name || undefined,
  item_variant: item.selectedSize || item.size || undefined,
  price: item.price,
  quantity,
});

export const trackViewItem = (product) => {
  trackEvent("view_item", {
    currency: "INR",
    value: product.price,
    items: [
      {
        item_id: product._id,
        item_name: product.name,
        item_category: product.category?.name || undefined,
        price: product.price,
      },
    ],
  });
  trackMetaEvent("ViewContent", {
    content_ids: [product._id],
    content_type: "product",
    content_name: product.name,
    currency: "INR",
    value: product.price,
  });
};

export const trackAddToCart = (item, quantity) => {
  trackEvent("add_to_cart", {
    currency: "INR",
    value: item.price * quantity,
    items: [toGa4Item(item, quantity)],
  });
  trackMetaEvent("AddToCart", {
    content_ids: [item.productId || item._id],
    content_type: "product",
    content_name: item.name,
    currency: "INR",
    value: item.price * quantity,
  });
};

export const trackRemoveFromCart = (item) => {
  trackEvent("remove_from_cart", {
    currency: "INR",
    value: item.price * item.quantity,
    items: [toGa4Item(item, item.quantity)],
  });
};

// Cart viewed (drawer opened, or the cart page shown). Same value and item
// shape as begin_checkout below, so GA4 can show cart -> checkout drop-off
// (checkout login audit S1, 2026-12-14).
export const trackViewCart = (cartItems, value) => {
  trackEvent("view_cart", {
    currency: "INR",
    value,
    items: cartItems.map((item) => toGa4Item(item, item.quantity)),
  });
};

// Sign-in and sign-up. Called only after the server confirmed them -- never
// on a button click -- and the only parameter is the method ("email" or
// "google"): no name, email, mobile or user id is ever sent. The server's
// Google response has no "new account" flag (only needsMobile), so a new
// Google customer is counted as login {method: "google"}, not sign_up.
export const trackLogin = (method) => trackEvent("login", { method });
export const trackSignUp = (method) => trackEvent("sign_up", { method });

export const trackBeginCheckout = (cartItems, value) => {
  trackEvent("begin_checkout", {
    currency: "INR",
    value,
    items: cartItems.map((item) => toGa4Item(item, item.quantity)),
  });
  trackMetaEvent("InitiateCheckout", {
    content_ids: cartItems.map((item) => item.productId || item._id),
    content_type: "product",
    currency: "INR",
    value,
    num_items: cartItems.reduce((sum, item) => sum + item.quantity, 0),
  });
};

// Built from `order.orderItems` (the server-confirmed line items), not a
// `cartItems` param, so every path that ends in a real payment can call
// this the same way regardless of what's in the live cart at that
// moment — in particular the "Pay Now" resume flow (razorpay.js), which
// re-verifies a payment for an order placed in an earlier session and has
// no live cart to read from at all. Before this, that path verified the
// payment successfully but never fired `purchase`, silently undercounting
// real revenue in GA4.
export const trackPurchase = (order) => {
  trackEvent("purchase", {
    // Server-generated ObjectId, unique per order -- GA4 uses this to
    // de-duplicate a purchase event that somehow fires twice for the
    // same transaction.
    transaction_id: order._id,
    currency: "INR",
    value: order.totalPrice,
    shipping: order.deliveryFee || 0,
    items: (order.orderItems || []).map((item) => ({
      item_id: item.product?._id || item.product,
      item_name: item.name,
      item_variant: item.size || undefined,
      price: item.price,
      quantity: item.quantity,
    })),
  });
  trackMetaEvent("Purchase", {
    content_ids: (order.orderItems || []).map((item) => item.product?._id || item.product),
    content_type: "product",
    currency: "INR",
    value: order.totalPrice,
    num_items: (order.orderItems || []).reduce((sum, item) => sum + item.quantity, 0),
  });
};

// Fired when a search is actually submitted (typed Enter/Go, or a voice
// search result) — not on every keystroke, which would flood GA4 with
// partial queries instead of one event per real search intent.
export const trackSearch = (searchTerm) => {
  trackEvent("search", { search_term: searchTerm });
};

// Homepage hero banners -- GA4's recommended promotion events. `params`
// comes from utils/heroPromotion.js: promotion_id, promotion_name,
// creative_slot and device (a custom parameter; register it as a custom
// dimension in GA4 to report on it). GA4 fills its built-in promotion
// dimensions (Item promotion ID/name/creative slot) from `items`, which
// these events require, so the banner also goes in as the one item.
const promotionPayload = (params) => ({
  ...params,
  items: [
    {
      item_id: params.promotion_id,
      item_name: params.promotion_name,
      promotion_id: params.promotion_id,
      promotion_name: params.promotion_name,
      creative_slot: params.creative_slot,
    },
  ],
});

export const trackViewPromotion = (params) => trackEvent("view_promotion", promotionPayload(params));

export const trackSelectPromotion = (params) => trackEvent("select_promotion", promotionPayload(params));

// Fired when a customer picks a specific product out of a list — a
// product grid, the header's search-suggestions dropdown, etc. `listName`
// identifies which surface the click came from, since the same product
// can be reached from several different listings.
//
// `listId` (optional) names the homepage section a product card sits in
// (home_new_arrivals, home_recently_viewed, home_clearance). It goes in
// GA4's item_list_id so item_list_name -- and every existing report built
// on it -- stays exactly as before; calls without it send no
// item_list_id key at all.
export const trackSelectItem = (product, listName = "product_list", listId) => {
  trackEvent("select_item", {
    item_list_name: listName,
    ...(listId ? { item_list_id: listId } : {}),
    items: [
      {
        item_id: product._id,
        item_name: product.name,
        item_category: product.category?.name || undefined,
        price: product.price,
      },
    ],
  });
};

// A product list was seen (merchandising audit Phase 0): which products
// were shown, in what order, on which list -- the impressions that
// exposure and click-through per product are measured from. Sent once per
// list by useListImpression, never per card or per scroll.
const VIEW_ITEM_LIST_MAX_ITEMS = 100;

export const trackViewItemList = (listId, listName, products) => {
  if (!listId || !Array.isArray(products) || products.length === 0) return;
  trackEvent("view_item_list", {
    item_list_id: listId,
    item_list_name: listName || listId,
    items: products.slice(0, VIEW_ITEM_LIST_MAX_ITEMS).map((product, index) => ({
      item_id: product._id,
      item_name: product.name,
      item_category: product.category?.name || undefined,
      price: product.price,
      index,
    })),
  });
};

// Homepage sections that send select_content when one of their links
// (a category, size, price range or "view all" link -- not a product
// card, which uses trackSelectItem's listId) is clicked. Reported in GA4
// through the event-scoped custom dimension `home_section`.
export const HOME_SECTIONS = Object.freeze([
  "home_category_grid",
  "home_quick_links",
  "home_size_showcase",
  "home_shop_by_price",
  "home_new_arrivals",
  "home_clearance",
]);

// Only a category/subcategory slug, a price number or a short fixed word
// ("view_all") -- never free text that could carry personal data.
const SAFE_TARGET = /^[a-z0-9][a-z0-9_-]{0,79}$/;

export const trackHomeSectionClick = (section, target) => {
  const id = typeof target === "number" ? String(target) : target;
  if (!HOME_SECTIONS.includes(section) || typeof id !== "string" || !SAFE_TARGET.test(id)) return;
  trackEvent("select_content", { content_type: "home_section", home_section: section, item_id: id });
};

// home_scroll_25 / _50 / _75 / _90: how far down the homepage a visitor got
// (see utils/homeScrollDepth.js). The depth is in the event name so GA4
// reports it without registering a custom dimension.
export const trackHomeScroll = (depth) => {
  if (![25, 50, 75, 90].includes(depth)) return;
  trackEvent(`home_scroll_${depth}`, {});
};

// Fired once a payment method is actually selected on the checkout page
// (not a GA4-standard-named event otherwise, but "add_payment_info" is
// the real recommended GA4 e-commerce event name for this step).
export const trackAddPaymentInfo = (paymentMethod, value) => {
  trackEvent("add_payment_info", {
    currency: "INR",
    value,
    payment_type: paymentMethod,
  });
};

// Fired when a category/subcategory facet filter is actually applied
// (the mobile bottom-sheet's "Apply" button, or the desktop sidebar's
// instant-apply toggle) — not on every intermediate draft checkbox click,
// same "real intent, not every keystroke" reasoning as trackSearch above.
export const trackFilter = (filterName, filterValue) => {
  trackEvent("filter", { filter_name: filterName, filter_value: filterValue });
};

// A click on a "talk to us on WhatsApp" enquiry link (customers blocked by the UP-only delivery gate,
// and the product page's "Ask on WhatsApp" button). It counts CLICKS only: not that a message was
// sent (the customer still has to press Send in WhatsApp), not a lead, not a purchase. `source` says
// where the link was; no PIN, phone number or message text is ever sent.
// `language` (en/hi) is sent by the delivery-confirmation enquiry (2026-12-16); calls without it send
// { source } only, as before. Never a PIN, city/state, phone, name or message text.
export const trackWhatsAppEnquiryClick = (source, language) => {
  trackEvent("whatsapp_enquiry_click", language === "en" || language === "hi" ? { source, language } : { source });
};

// Bulk Orders: one event NAME per place, so GA4 shows them apart without a registered custom dimension.
// place: menu_desktop | menu_mobile | footer (links to the page) or page_blanket | page_bedsheet |
// page_comforter | page_other (its WhatsApp buttons). Counts clicks only; nothing personal is sent.
export const trackBulkOrderClick = (place, language) => trackEvent(`bulk_${place}_click`, { language });

// Snake game (/play, /hi/play). Only the score, the page language, the active play time, a milestone number and a
// predefined Shop destination -- no PIN, phone, customer id, message text or anything else, and never an e-commerce
// event. These are not shop conversions. `snake_game_over` is a real Game Over only (a win is not one).
export const trackSnakeGameStart = (language) => trackEvent("snake_game_start", { language });
export const trackSnakeGameOver = (score, language, durationSeconds) =>
  trackEvent("snake_game_over", { score, language, duration_seconds: durationSeconds });
export const trackSnakeGameRestart = (score, language) => trackEvent("snake_game_restart", { score, language });
export const trackSnakeMilestone = (milestoneScore, language) => trackEvent("snake_milestone", { milestone_score: milestoneScore, language });
export const trackSnakeCouponShown = (score, language) => trackEvent("snake_coupon_shown", { score, language });
export const trackSnakeShopClick = (score, language, destination) => trackEvent("snake_shop_click", { score, language, destination });
// The player pressed "Share on WhatsApp" on the game over screen: the language only (nothing about the share itself).
export const trackSnakeWhatsAppShare = (language) => trackEvent("snake_whatsapp_share", { language });

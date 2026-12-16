import { test, expect } from "@playwright/test";

// WhatsApp enquiry for customers outside the UP delivery area (2026-12-09), now a delivery-confirmation
// enquiry (2026-12-16, owner-approved wording): a PIN outside UP, a PIN whose state is ambiguous, or a
// local-only product on a UP PIN outside the express area shows the approved message, a "Confirm Delivery
// on WhatsApp" button and a disclaimer instead of a plain red "not available". The order gate is unchanged.
// - Blocked by the UP-only gate (reason not_serviceable): the product page's PIN check and the checkout's
//   blocked step show an enquiry block under the existing red server message. It is NOT an order path: the
//   gate is unchanged (Place Order stays disabled) and the text never promises delivery outside UP.
// - The product page's green WhatsApp button: "Order on WhatsApp" (with price) only after a verified
//   serviceable UP PIN was checked on this page; otherwise "Ask on WhatsApp" with an enquiry message.
// - WhatsApp only opens pre-filled; the customer presses Send. GA4 gets one click event with no personal data.
// All API calls are mocked and every non-GET is aborted. Attribute/text checks only, so it runs the same on
// the dev server (CI) and on a production build.

test.setTimeout(120_000);

const PHONE = "9876543210";
const PINS = {
  "201301": { success: true, found: true, deliverable: true, fastDelivery: true, areaName: "Ghaziabad", reason: null },
  "226001": { success: true, found: true, deliverable: true, fastDelivery: false, district: "Lucknow", state: "Uttar Pradesh", reason: null },
  "302001": { success: true, found: true, deliverable: false, reason: "not_serviceable", district: "Jaipur", state: "Rajasthan", message: "We currently deliver only within Uttar Pradesh.", messageHi: "हम अभी केवल उत्तर प्रदेश में डिलीवरी करते हैं।" },
  "110001": { success: true, found: true, deliverable: false, reason: "not_serviceable", district: "Central Delhi", state: "Delhi", message: "We currently deliver only within Uttar Pradesh.", messageHi: "हम अभी केवल उत्तर प्रदेश में डिलीवरी करते हैं।" },
  "131001": { success: true, found: true, deliverable: false, reason: "not_serviceable", district: "Sonipat", state: "Haryana", message: "We currently deliver only within Uttar Pradesh.", messageHi: "हम अभी केवल उत्तर प्रदेश में डिलीवरी करते हैं।" },
  "999998": { success: true, found: false, deliverable: false, reason: "ambiguous", message: "We couldn't confirm the state for this PIN code.", messageHi: "हम इस पिन कोड का राज्य पक्का नहीं कर पाए।" },
  "560001": {
    success: true, found: true, deliverable: false, reason: "not_serviceable",
    message: "We currently deliver only within Uttar Pradesh.", messageHi: "हम अभी केवल उत्तर प्रदेश में डिलीवरी करते हैं।",
  },
  "999999": {
    success: true, found: false, deliverable: false, reason: "unverified",
    message: "We couldn't verify this PIN code right now.", messageHi: "अभी इस PIN कोड की जांच नहीं हो पाई।",
  },
};
const SETTINGS = { freeShippingThreshold: 499, deliveryFee: 0, codCharge: 50, shippingTiers: [], bundleRules: [], phone: PHONE };

const CATEGORY = { _id: "c1", name: "Bedsheets", nameHi: "बेडशीट", slug: "bedsheets", isActive: true, image: "" };
const PRODUCT = {
  _id: "p1", name: "Royal Blue Bedsheet", nameHi: "रॉयल ब्लू बेडशीट", slug: "test-bedsheet-1", price: 1275, oldPrice: 0, stock: 5, isActive: true,
  image: "", images: [], rating: 5, category: CATEGORY, subcategories: [], variants: [], averageRating: 0, totalReviews: 0, createdAt: "2026-11-01T10:00:00.000Z",
};
const LOCAL_PRODUCT = { ...PRODUCT, _id: "p2", slug: "local-bedsheet", name: "Local Mattress", nameHi: "लोकल गद्दा", localDeliveryOnly: true };
const cartItem = (id, name, nameHi) => ({
  _id: id, productId: id, name, nameHi, slug: id, price: 500, stock: 5, quantity: 1, selectedSize: "", isReturnable: true, image: "", category: { _id: "c1", name: "Bedsheets", slug: "bedsheets" },
});
const CART = [
  cartItem("i1", "Item One"), cartItem("i2", "Item Two"), cartItem("i3", "Item Three"), cartItem("i4", "Item Four"),
];
const addressWithPin = (pincode) => ({ _id: "a1", fullName: "Test Customer", phone: "9999999999", addressLine1: "Sector 3", city: "Bengaluru", state: "Karnataka", pincode, isDefault: true });

// gates: { "<pin>": promise } holds that PIN's delivery check until the promise resolves.
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

async function setup(page, { lang = "en", cart = null, addressPin = null, gates = {}, sequence = {}, phone = PHONE } = {}) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    const p = url.pathname;
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (p === "/api/settings") return json({ settings: { ...SETTINGS, phone } });
    if (p === "/api/rewards/public") return json({ loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 10, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } });
    if (p.startsWith("/api/delivery/check-pincode/")) {
      const pin = p.split("/").pop();
      // sequence: { "<pin>": [{ gate, body }, ...] } answers the 1st, 2nd... call for the SAME pin differently.
      const step = sequence[pin] && sequence[pin].shift();
      if (step) {
        await step.gate;
        return route.fulfill({ json: step.body });
      }
      if (gates[pin]) await gates[pin];
      return route.fulfill({ json: PINS[pin] || PINS["999999"] });
    }
    if (p === "/api/addresses") return json({ addresses: addressPin ? [addressWithPin(addressPin)] : [] });
    if (p === "/api/coupons/first-order-offer") return json({ coupon: null });
    if (p === "/api/rewards/my-summary") return json({ summary: { available: 0, pendingTotal: 0 } });
    if (p === "/api/products/p1") return json({ product: PRODUCT });
    if (p === "/api/products/p1/related") return json({ products: [] });
    if (p === "/api/products/p2") return json({ product: LOCAL_PRODUCT });
    if (p === "/api/products/p2/related") return json({ products: [] });
    const cartLine = p.match(/^\/api\/products\/(i\d)$/);
    if (cartLine) return json({ product: { ...cart.find((c) => c._id === cartLine[1]) } });
    return json({ products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [], totalReviews: 0, averageRating: 0 });
  });
  await page.addInitScript(({ lang, cart }) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.__ga = [];
    window.gtag = (...args) => window.__ga.push(args);
    if (cart) {
      localStorage.setItem("cartItems", JSON.stringify(cart));
      localStorage.setItem("token", "e2e-token");
      localStorage.setItem("user", JSON.stringify({ _id: "u1", name: "Test", email: "t@example.com", role: "user" }));
    }
  }, { lang, cart });
}

// The product page's own PIN checker (the header has another one, inside a closed dropdown).
const pinInput = (page) => page.locator('input[placeholder="Enter pincode"], input[placeholder="पिनकोड डालें"]').last();
const checkPin = async (page, pin) => {
  await pinInput(page).fill(pin);
  await pinInput(page).press("Enter");
};
const messageOf = async (locator) => new URL(await locator.getAttribute("href")).searchParams.get("text");
const ENQUIRY_BUTTON_EN = "Confirm Delivery on WhatsApp";
const ENQUIRY_BUTTON_HI = "WhatsApp पर डिलीवरी कन्फर्म करें";
const ENQUIRY_TEXT_EN = "Delivery availability at your location needs confirmation. Please click the WhatsApp button to check whether delivery can be arranged for your PIN code.";
const ENQUIRY_TEXT_HI = "आपके PIN code पर डिलीवरी की उपलब्धता की पुष्टि आवश्यक है। कृपया WhatsApp बटन पर क्लिक करके जानकारी प्राप्त करें।";
const DISCLAIMER_EN = "A WhatsApp enquiry does not confirm delivery. Final delivery confirmation will be provided by us.";
const DISCLAIMER_HI = "WhatsApp पर पूछताछ करने से डिलीवरी की पुष्टि नहीं होती। डिलीवरी की अंतिम पुष्टि हमारी ओर से की जाएगी।";
const RED_EN = "We currently deliver only within Uttar Pradesh.";

test("WE-E1 product page, PIN outside UP: approved message + Confirm Delivery button + disclaimer instead of the red message; pre-filled enquiry", async ({ page }) => {
  await setup(page);
  let popups = 0;
  page.context().on("page", () => popups++);
  await page.goto("/product/p1/test-bedsheet-1");
  await page.getByRole("button", { name: "+", exact: true }).click();
  await checkPin(page, "560001");
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(DISCLAIMER_EN)).toBeVisible();
  await expect(page.getByText(RED_EN)).toHaveCount(0);
  await expect(page.getByText("WhatsApp will open with a pre-filled message.", { exact: false })).toBeVisible();
  const button = page.getByRole("link", { name: ENQUIRY_BUTTON_EN });
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("target", "_blank");
  await expect(button).toHaveAttribute("rel", /noopener/);
  const href = await button.getAttribute("href");
  expect(href.startsWith(`https://wa.me/91${PHONE}?text=`)).toBe(true);
  const msg = await messageOf(button);
  expect(msg).toContain("I want to enquire about delivery availability for PIN code 560001.");
  expect(msg).toContain("Product: Royal Blue Bedsheet");
  expect(msg).toContain("Quantity: 2");
  expect(msg).toContain("Link: https://www.mittalcollections.com/product/p1/test-bedsheet-1");
  expect(msg).toContain("Please confirm whether delivery can be arranged.");
  expect(msg.toLowerCase()).not.toMatch(/i want to order|₹|price/);
  // Nothing opened by itself: the customer has to click and then press Send in WhatsApp.
  await page.waitForTimeout(500);
  expect(popups).toBe(0);
  // The gate is unchanged: the page still offers no way to order from this PIN through the site.
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toHaveCount(0);
});

test("WE-E2 product page, verified UP PIN: no enquiry block; the green button stays 'Order on WhatsApp' with the order message", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await checkPin(page, "201301");
  await expect(page.getByText("Eligible for 24-Hour Express Delivery", { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0);
  const order = page.getByRole("link", { name: "Order on WhatsApp" });
  await expect(order).toBeVisible();
  const msg = await messageOf(order);
  expect(msg).toContain("I want to order this product");
  expect(msg).toContain("₹");
});

test("WE-E3 product page, no PIN checked yet: the green button is 'Ask on WhatsApp' with an enquiry message (no order, no price)", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  const ask = page.getByRole("link", { name: "Ask on WhatsApp" });
  await expect(ask).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toHaveCount(0);
  const msg = await messageOf(ask);
  expect(msg).toContain("Product: *Royal Blue Bedsheet*");
  expect(msg).not.toContain("PIN");
  expect(msg.toLowerCase()).not.toMatch(/order|₹|price|deliver/);
});

test("WE-E4 product page, PIN that cannot be verified: no enquiry block; the button stays 'Ask on WhatsApp'", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await checkPin(page, "999999");
  await expect(page.getByText("We couldn't verify this PIN code right now.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ask on WhatsApp" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toHaveCount(0);
});

test("WE-E5 product page: the green button follows the PIN, and editing the PIN resets it", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByRole("link", { name: "Ask on WhatsApp" })).toBeVisible({ timeout: 60_000 });
  await checkPin(page, "226001");
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toBeVisible({ timeout: 60_000 });
  await pinInput(page).fill("22600");
  await expect(page.getByRole("link", { name: "Ask on WhatsApp" })).toBeVisible();
  await checkPin(page, "560001");
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Ask on WhatsApp" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toHaveCount(0);
  await pinInput(page).fill("5600");
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0);
});

test("WE-E6 Hindi product page: Hindi texts and a /hi/ product link", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/hi/product/p1/test-bedsheet-1");
  await checkPin(page, "560001");
  await expect(page.getByText(ENQUIRY_TEXT_HI)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(DISCLAIMER_HI)).toBeVisible();
  await expect(page.getByText("हम अभी केवल उत्तर प्रदेश में डिलीवरी करते हैं।")).toHaveCount(0);
  await expect(page.getByText("WhatsApp एक पहले से भरे संदेश के साथ खुलेगा", { exact: false })).toBeVisible();
  const button = page.getByRole("link", { name: ENQUIRY_BUTTON_HI });
  await expect(button).toBeVisible();
  const msg = await messageOf(button);
  expect(msg).toContain("मुझे PIN code 560001 पर डिलीवरी की उपलब्धता के बारे में जानकारी चाहिए।");
  expect(msg).toContain("प्रोडक्ट: रॉयल ब्लू बेडशीट");
  expect(msg).toContain("लिंक: https://www.mittalcollections.com/hi/product/p1/test-bedsheet-1");
});

test("WE-E7 GA4: one whatsapp_enquiry_click per click, with source + language only; no personal data, no purchase events", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await checkPin(page, "560001");
  const button = page.getByRole("link", { name: ENQUIRY_BUTTON_EN });
  await expect(button).toBeVisible({ timeout: 60_000 });
  const before = await page.evaluate(() => window.__ga.length);
  expect(await page.evaluate(() => window.__ga.filter((a) => a[1] === "whatsapp_enquiry_click").length)).toBe(0);
  const [popup] = await Promise.all([page.waitForEvent("popup"), button.click()]);
  await popup.close();
  const calls = await page.evaluate(() => window.__ga);
  const clicks = calls.filter((a) => a[0] === "event" && a[1] === "whatsapp_enquiry_click");
  expect(clicks).toHaveLength(1);
  expect(clicks[0][2]).toEqual({ source: "product_pin_blocked", language: "en" });
  // Only what the click itself sent (the page already sent its own view_item with the product name earlier).
  const everything = JSON.stringify(calls.slice(before));
  for (const secret of ["560001", PHONE, "enquire", "Royal Blue", "Link:", "Bengaluru", "Karnataka"]) expect(everything).not.toContain(secret);
  for (const forbidden of ["begin_checkout", "purchase", "add_to_cart", "add_payment_info"]) {
    expect(calls.filter((a) => a[1] === forbidden)).toHaveLength(0);
  }
});

test("WE-E8 checkout, address PIN outside UP: Place Order stays blocked; delivery enquiry lists at most 3 products and 'and 1 more'", async ({ page }) => {
  await setup(page, { cart: CART, addressPin: "560001" });
  await page.goto("/checkout");
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: /place order/i })).toBeDisabled();
  await expect(page.getByText(DISCLAIMER_EN)).toBeVisible();
  const button = page.getByRole("link", { name: ENQUIRY_BUTTON_EN });
  const msg = await messageOf(button);
  for (const name of ["Item One", "Item Two", "Item Three"]) expect(msg).toContain(`Product: ${name} (Quantity: 1)`);
  expect(msg).not.toContain("Item Four");
  expect(msg).toContain("and 1 more");
  expect(msg).toContain("PIN code 560001");
  expect(msg).toContain("https://www.mittalcollections.com/product/i1/");
  expect(msg.toLowerCase()).not.toMatch(/i want to order|₹|price/);
  // The block does not unlock anything: still blocked after it is on screen.
  await expect(page.getByRole("button", { name: /place order/i })).toBeDisabled();
});

test("WE-E9 checkout, address PIN inside UP: no enquiry block and Place Order is not blocked", async ({ page }) => {
  await setup(page, { cart: CART, addressPin: "201301" });
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: /place order/i })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: /place order/i })).toBeEnabled();
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0);
  // (The site-wide floating WhatsApp button exists on every page; the enquiry button must not.)
  await expect(page.getByRole("link", { name: ENQUIRY_BUTTON_EN })).toHaveCount(0);
});

test("WE-E10 Hindi checkout, PIN outside UP: Hindi enquiry block and button", async ({ page }) => {
  await setup(page, { lang: "hi", cart: CART, addressPin: "560001" });
  await page.goto("/checkout");
  await expect(page.getByText(ENQUIRY_TEXT_HI)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(DISCLAIMER_HI)).toBeVisible();
  await expect(page.getByRole("link", { name: ENQUIRY_BUTTON_HI })).toBeVisible();
  await expect(page.getByRole("button", { name: /ऑर्डर|place order/i }).first()).toBeDisabled();
});

// ---- Races between delivery checks (review fix, 2026-12-09) ----------------------------------------
// A slow answer for an OLD PIN must never change what the page shows for the PIN that is in the field now:
// the green button must not become "Order on WhatsApp" for a PIN outside UP.
const pinResponse = (page, pin) => page.waitForResponse((r) => r.url().includes(`/check-pincode/${pin}`));
const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const noOrderButton = async (page) => {
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ask on WhatsApp" })).toBeVisible();
};

test("WE-E11 race A: the UP answer arrives AFTER the outside-UP answer; the page keeps the outside-UP result", async ({ page }) => {
  const slowUp = deferred();
  await setup(page, { gates: { "201301": slowUp.promise } });
  await page.goto("/product/p1/test-bedsheet-1");
  await pinInput(page).fill("201301");
  await pinInput(page).press("Enter"); // held
  await pinInput(page).fill("560001");
  await pinInput(page).press("Enter"); // answered at once
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await noOrderButton(page);
  const stale = pinResponse(page, "201301");
  slowUp.resolve();
  await stale;
  await settle(page);
  await noOrderButton(page);
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible();
  await expect(page.getByText(RED_EN)).toHaveCount(0);
  await expect(page.getByText("Eligible for 24-Hour Express Delivery", { exact: false })).toHaveCount(0);
  expect(await pinInput(page).inputValue()).toBe("560001");
});

test("WE-E12 race B: the OLD answer arrives first, then the new one; nothing of the old PIN is ever shown", async ({ page }) => {
  const slowUp = deferred();
  const slowOut = deferred();
  await setup(page, { gates: { "201301": slowUp.promise, "560001": slowOut.promise } });
  await page.goto("/product/p1/test-bedsheet-1");
  await pinInput(page).fill("201301");
  await pinInput(page).press("Enter"); // held
  await pinInput(page).fill("560001");
  await pinInput(page).press("Enter"); // held
  const stale = pinResponse(page, "201301");
  slowUp.resolve(); // the stale answer comes back first
  await stale;
  await settle(page);
  await noOrderButton(page);
  await expect(page.getByText("Eligible for 24-Hour Express Delivery", { exact: false })).toHaveCount(0);
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0); // the latest check has not answered yet
  slowOut.resolve();
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await noOrderButton(page);
});

test("WE-E13 race C: the PIN is edited while a check is pending; the old answer changes nothing and the button is usable at once", async ({ page }) => {
  const slowUp = deferred();
  await setup(page, { gates: { "201301": slowUp.promise } });
  await page.goto("/product/p1/test-bedsheet-1");
  await pinInput(page).fill("201301");
  await pinInput(page).press("Enter"); // held: the Check button shows "..."
  await pinInput(page).fill("226001"); // edited, not checked yet
  const checkButton = page.getByRole("button", { name: "Check", exact: true }).last();
  await expect(checkButton).toBeEnabled(); // loading was invalidated by the edit
  const stale = pinResponse(page, "201301");
  slowUp.resolve();
  await stale;
  await settle(page);
  await expect(page.getByText("Eligible for 24-Hour Express Delivery", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Delivery available at this PIN code")).toHaveCount(0);
  await noOrderButton(page);
  await expect(checkButton).toBeEnabled(); // the stale answer did not touch the loading state
  // The component still works: checking the edited PIN gives its own result.
  await pinInput(page).press("Enter");
  await expect(page.getByText("Delivery available at this PIN code")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toBeVisible();
});

test("WE-E14 race D: two checks of the SAME PIN overlap; the older answer arrives last and is ignored", async ({ page }) => {
  // Same PIN, different answers on purpose (older = serviceable, newer = not serviceable), so a stale write is visible.
  const gateOld = deferred();
  const gateNew = deferred();
  await setup(page, {
    sequence: { "201301": [{ gate: gateOld.promise, body: PINS["201301"] }, { gate: gateNew.promise, body: PINS["560001"] }] },
  });
  await page.goto("/product/p1/test-bedsheet-1");
  await pinInput(page).fill("201301");
  await pinInput(page).press("Enter"); // request A (older), held
  await pinInput(page).press("Enter"); // request B (newer, same PIN), held
  const answers = page.waitForResponse((r) => r.url().includes("/check-pincode/201301"));
  gateNew.resolve(); // the newer answer comes first
  await answers;
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await noOrderButton(page);
  gateOld.resolve(); // the older (serviceable) answer arrives last
  await settle(page);
  await settle(page);
  await noOrderButton(page);
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible();
  await expect(page.getByText("Eligible for 24-Hour Express Delivery", { exact: false })).toHaveCount(0);
});

// ---- Delivery confirmation enquiry, new cases (2026-12-16) ------------------------------------------
for (const [pin, place] of [["302001", "Jaipur, Rajasthan"], ["110001", "Central Delhi, Delhi"], ["131001", "Sonipat, Haryana"]]) {
  test(`WE-E15 product page, ${place}: enquiry names the PIN, city and state`, async ({ page }) => {
    await setup(page);
    await page.goto("/product/p1/test-bedsheet-1");
    await checkPin(page, pin);
    const button = page.getByRole("link", { name: ENQUIRY_BUTTON_EN });
    await expect(button).toBeVisible({ timeout: 60_000 });
    expect(await messageOf(button)).toContain(`delivery availability for PIN code ${pin}, ${place}.`);
    await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toHaveCount(0);
  });
}

test("WE-E16 product page, ambiguous PIN: delivery enquiry (PIN only), no order button", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await checkPin(page, "999998");
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(DISCLAIMER_EN)).toBeVisible();
  const msg = await messageOf(page.getByRole("link", { name: ENQUIRY_BUTTON_EN }));
  expect(msg).toContain("for PIN code 999998.");
  await expect(page.getByRole("link", { name: "Order on WhatsApp" })).toHaveCount(0);
});

test("WE-E17 local-only product on a UP PIN outside the express area: delivery enquiry instead of 'can't be delivered'", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p2/local-bedsheet");
  await checkPin(page, "226001");
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Sorry, this item can't be delivered to your area")).toHaveCount(0);
  const msg = await messageOf(page.getByRole("link", { name: ENQUIRY_BUTTON_EN }));
  expect(msg).toContain("for PIN code 226001, Lucknow, Uttar Pradesh.");
  expect(msg).toContain("Product: Local Mattress");
  // the same product on an express PIN: no enquiry
  await checkPin(page, "201301");
  await expect(page.getByText("Eligible for 24-Hour Express Delivery", { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0);
});

test("WE-E18 serviceable UP PIN (standard) on a normal product: 'Delivery available', no enquiry", async ({ page }) => {
  await setup(page);
  await page.goto("/product/p1/test-bedsheet-1");
  await checkPin(page, "226001");
  await expect(page.getByText("Delivery available at this PIN code")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0);
});

test("WE-E19 invalid / empty PIN: validation as before, nothing opens", async ({ page }) => {
  await setup(page);
  let popups = 0;
  page.context().on("page", () => popups++);
  await page.goto("/product/p1/test-bedsheet-1");
  const check = page.getByRole("button", { name: "Check", exact: true }).last();
  await expect(check).toBeDisabled({ timeout: 60_000 }); // empty PIN: cannot check
  await pinInput(page).fill("12");
  await expect(check).toBeDisabled();
  await expect(page.getByRole("link", { name: ENQUIRY_BUTTON_EN })).toHaveCount(0);
  expect(popups).toBe(0);
});

test("WE-E20 no WhatsApp number configured: the server's red message stays, no enquiry button (nothing invented)", async ({ page }) => {
  await setup(page, { phone: "" });
  await page.goto("/product/p1/test-bedsheet-1");
  await checkPin(page, "302001");
  await expect(page.getByText(RED_EN)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: ENQUIRY_BUTTON_EN })).toHaveCount(0);
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toHaveCount(0);
});

test("WE-E21 checkout, local-only item + UP PIN outside the express area: the 'remove it' message stays, delivery enquiry added, Place Order blocked", async ({ page }) => {
  const cart = [{ ...cartItem("i1", "Local Mattress"), localDeliveryOnly: true }, cartItem("i2", "Item Two")];
  await setup(page, { cart, addressPin: "226001" });
  await page.goto("/checkout");
  await expect(page.getByText("Sorry, an item in your cart can't be delivered to this address.", { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(ENQUIRY_TEXT_EN)).toBeVisible();
  await expect(page.getByText(DISCLAIMER_EN)).toBeVisible();
  const msg = await messageOf(page.getByRole("link", { name: ENQUIRY_BUTTON_EN }));
  expect(msg).toContain("for PIN code 226001, Lucknow, Uttar Pradesh.");
  expect(msg).toContain("Product: Local Mattress");
  await expect(page.getByRole("button", { name: /place order/i })).toBeDisabled();
});

import { useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";

import {
  getProductForPOS,
  lookupCustomerByMobile,
  recordOfflineSale,
  getOfflineSales,
  voidOfflineSale,
} from "../../services/posService";
import {
  getPosCart,
  addToPosCart,
  updatePosCartQuantity,
  updatePosCartPrice,
  updatePosCartPriceReason,
  removeFromPosCart,
  clearPosCart,
} from "../../utils/posCart";
import { imgUrl } from "../../services/api";
import { POS_PAYMENT_METHODS, paymentLabel, istToday, creditCustomerError } from "../../utils/posPayment";

function AdminPOS() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [cart, setCart] = useState([]);
  const [loading, setLoading] = useState(true);

  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [saleDate, setSaleDate] = useState(istToday);
  const [comment, setComment] = useState("");
  const [customerMobile, setCustomerMobile] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerFound, setCustomerFound] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [discountInput, setDiscountInput] = useState("");
  const [paymentProofFile, setPaymentProofFile] = useState(null);
  const [paymentProofPreview, setPaymentProofPreview] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [sale, setSale] = useState(null);

  // A scanned product with size variants can't be added straight to the
  // cart — which size was physically handed over matters for stock
  // accuracy (see posCart.js/reserveStockForItems), so it waits here
  // until the staff member picks one.
  const [pendingVariantProduct, setPendingVariantProduct] = useState(null);

  const [recentSales, setRecentSales] = useState([]);
  const [voidingId, setVoidingId] = useState(null);

  const loadRecentSales = async () => {
    const response = await getOfflineSales({ page: 1, limit: 10 });
    if (response.success) setRecentSales(response.sales);
  };

  const handleVoidSale = async (saleId) => {
    if (!window.confirm("Void this sale? Stock will be restored and any loyalty points reversed.")) {
      return;
    }

    const reason = window.prompt("Reason for voiding (optional):") || "";

    setVoidingId(saleId);
    const response = await voidOfflineSale(saleId, reason);
    setVoidingId(null);

    if (response.success) {
      toast.success("Sale voided — stock restored");
      loadRecentSales();
    } else {
      toast.error(response.message || "Unable to void sale");
    }
  };

  // Guards against React StrictMode's deliberate double-invoke of
  // effects in development (and any other accidental double-mount) —
  // without this, scanning one QR code could add the same product
  // twice. Keyed by id so scanning a *different* product right after
  // still runs normally.
  const scannedIdRef = useRef(null);

  // Scanning a QR code (i.e. landing here with an :id) adds that
  // product to the cart, then falls through to showing the cart —
  // scanning a second code just adds a second line, same as before.
  useEffect(() => {
    const scanIntoCart = async () => {
      if (id && scannedIdRef.current !== id) {
        scannedIdRef.current = id;
        const response = await getProductForPOS(id);

        if (response.success) {
          if (response.product.stock <= 0) {
            toast.error(`${response.product.name} is out of stock`);
          } else if (response.product.variants?.length > 0) {
            setPendingVariantProduct(response.product);
          } else {
            addToPosCart(response.product);
            toast.success(`${response.product.name} added to cart`);
          }
        } else {
          toast.error("Product not found");
        }

        // Drop the :id from the URL so refreshing/back-navigating
        // doesn't re-add the same scan again.
        navigate("/admin/pos", { replace: true });
      }

      setCart(getPosCart());
      setLoading(false);
    };

    scanIntoCart();
    loadRecentSales();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleQuantityChange = (productId, size, quantity) => {
    setCart(updatePosCartQuantity(productId, size, quantity));
  };

  const handlePriceChange = (productId, size, unitPrice) => {
    setCart(updatePosCartPrice(productId, size, unitPrice));
  };

  const handlePriceReasonChange = (productId, size, reason) => {
    setCart(updatePosCartPriceReason(productId, size, reason));
  };

  const handleRemove = (productId, size) => {
    setCart(removeFromPosCart(productId, size));
  };

  const handlePickVariant = (variant) => {
    addToPosCart(pendingVariantProduct, variant);
    toast.success(
      `${pendingVariantProduct.name} (${variant.size}) added to cart`,
    );
    setCart(getPosCart());
    setPendingVariantProduct(null);
  };

  const handleMobileBlur = async () => {
    if (!/^[6-9]\d{9}$/.test(customerMobile)) {
      setCustomerFound(false);
      return;
    }

    setLookingUp(true);
    const response = await lookupCustomerByMobile(customerMobile);
    setLookingUp(false);

    if (response.success && response.customer) {
      setCustomerName(response.customer.name);
      setCustomerFound(true);
    } else {
      setCustomerFound(false);
    }
  };

  const cartTotal = cart.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice,
    0,
  );

  // Clamped the same way the server clamps it, so what the admin sees
  // here matches what actually gets saved — never negative, never more
  // than the cart itself.
  const discountAmount = Math.min(
    Math.max(Number(discountInput) || 0, 0),
    cartTotal,
  );
  const finalAmount = cartTotal - discountAmount;

  const handlePaymentProofChange = (e) => {
    const file = e.target.files?.[0] || null;
    setPaymentProofFile(file);
    setPaymentProofPreview(file ? URL.createObjectURL(file) : "");
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    setError("");

    if (cart.length === 0) {
      setError("Cart is empty");
      return;
    }

    // Server-enforced too (posController.js's buildSaleItems) — checked
    // here first so a staff member finds out before the round-trip,
    // right next to the price field that needs a reason, rather than
    // from a generic error after tapping "Complete Sale".
    const missingReason = cart.find(
      (item) =>
        Math.abs(item.unitPrice - item.originalPrice) > 0.01 &&
        !item.priceOverrideReason?.trim(),
    );
    if (missingReason) {
      setError(
        `Add a reason for "${missingReason.name}"'s changed price before completing the sale`,
      );
      return;
    }

    const customerError = creditCustomerError(paymentMethod, customerName, customerMobile);
    if (customerError) {
      setError(customerError);
      return;
    }

    setSubmitting(true);

    const response = await recordOfflineSale({
      items: cart.map((item) => ({
        productId: item.productId,
        size: item.size || "",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        priceOverrideReason: item.priceOverrideReason || "",
      })),
      paymentMethod,
      customerMobile,
      customerName,
      discountAmount,
      paymentProofFile: paymentMethod === "Credit" ? null : paymentProofFile,
      saleDate,
      comment,
    });

    setSubmitting(false);

    if (response.success) {
      clearPosCart();
      setSale(response.sale);
      loadRecentSales();
    } else {
      setError(response.message || "Unable to record sale");
    }
  };

  const whatsappLink = () => {
    const lines = [
      "Mittal Collections - Bill Receipt",
      ...sale.items.map(
        (i) =>
          `${i.productName}${i.size ? ` (${i.size})` : ""}: ${i.quantity} x ₹${i.unitPrice} = ₹${i.subtotal}`,
      ),
      ...(sale.discountAmount > 0 ? [`Discount: -₹${sale.discountAmount}`] : []),
      `Total: ₹${sale.totalAmount}`,
      `Payment: ${paymentLabel(sale.paymentMethod)}`,
      ...(sale.outstandingAmount > 0 ? [`Amount due: ₹${sale.outstandingAmount}`] : []),
      `Date: ${new Date(sale.createdAt).toLocaleString("en-IN")}`,
      "",
      "Thank you for shopping with us!",
    ];

    return `https://wa.me/91${sale.customerMobile}?text=${encodeURIComponent(lines.join("\n"))}`;
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading...</div>;
  }

  // ===== Size picker (scanned product has variants) =====
  if (pendingVariantProduct) {
    return (
      <div className="p-6 max-w-md mx-auto">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-3 mb-4">
            <img
              src={imgUrl(pendingVariantProduct.image)}
              alt={pendingVariantProduct.name}
              className="w-14 h-14 object-cover rounded-lg shrink-0"
            />
            <div>
              <p className="font-semibold text-slate-800">
                {pendingVariantProduct.name}
              </p>
              <p className="text-sm text-slate-500">
                Which size was handed over?
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {pendingVariantProduct.variants.map((variant) => (
              <button
                key={variant.size}
                type="button"
                disabled={variant.stock <= 0}
                onClick={() => handlePickVariant(variant)}
                className="w-full flex items-center justify-between border border-slate-300 rounded-lg px-4 py-3 hover:border-blue-500 hover:bg-blue-50 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-slate-300 disabled:hover:bg-transparent transition-colors"
              >
                <span className="font-medium text-slate-800">
                  {variant.size}
                </span>
                <span className="text-sm text-slate-500">
                  ₹{variant.price} · {variant.stock > 0 ? `${variant.stock} in stock` : "Out of stock"}
                </span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPendingVariantProduct(null)}
            className="w-full mt-4 text-sm text-slate-500 hover:underline"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // ===== Receipt view (after a successful sale) =====
  if (sale) {
    return (
      <div className="p-6 max-w-md mx-auto">
        <div className="bg-white border border-slate-200 rounded-xl p-6 print:border-0">
          <h2 className="text-xl font-bold text-slate-800 mb-1">
            Mittal Collections
          </h2>
          <p className="text-xs text-slate-400 mb-4">
            {new Date(sale.createdAt).toLocaleString("en-IN")}
          </p>

          <div className="border-t border-b border-slate-100 py-4 mb-4 text-sm space-y-1">
            {sale.items.map((item, i) => (
              <div key={`${item.product}::${item.size}::${i}`} className="flex justify-between">
                <span>
                  {item.productName}
                  {item.size && ` (${item.size})`}
                </span>
                <span>
                  {item.quantity} × ₹{item.unitPrice} = ₹{item.subtotal}
                </span>
              </div>
            ))}

            {sale.customerName && (
              <p className="text-slate-500 mt-2">
                Customer: {sale.customerName}
                {sale.customerMobile && ` (${sale.customerMobile})`}
              </p>
            )}
            <p className="text-slate-500">Payment: {paymentLabel(sale.paymentMethod)}</p>
            {sale.outstandingAmount > 0 && (
              <p className="font-medium text-red-600">Amount due: ₹{sale.outstandingAmount}</p>
            )}
            {sale.loyaltyPointsAwarded > 0 && (
              <p className="text-green-600 mt-1">
                +{sale.loyaltyPointsAwarded} loyalty points awarded
              </p>
            )}
          </div>

          {sale.discountAmount > 0 && (
            <div className="flex justify-between text-sm text-green-600 mb-1">
              <span>Discount</span>
              <span>−₹{sale.discountAmount}</span>
            </div>
          )}

          <div className="flex justify-between text-lg font-bold text-slate-900 mb-4">
            <span>Total</span>
            <span>₹{sale.totalAmount}</span>
          </div>

          {sale.paymentProofImage && (
            <div className="mb-6">
              <p className="text-xs text-slate-400 mb-1">Payment Proof</p>
              <img
                src={sale.paymentProofImage}
                alt="Payment proof"
                className="w-full max-h-64 object-contain rounded-lg border border-slate-200"
              />
            </div>
          )}

          <div className="flex flex-col gap-3 print:hidden">
            <button
              onClick={() => window.print()}
              className="bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full py-3 transition-colors"
            >
              Print Invoice
            </button>

            {sale.customerMobile && (
              <a
                href={whatsappLink()}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-green-600 hover:bg-green-700 text-white font-semibold rounded-full py-3 text-center transition-colors"
              >
                Send Bill on WhatsApp
              </a>
            )}

            <button
              onClick={() => {
                setSale(null);
                setCustomerMobile("");
                setCustomerName("");
                setCustomerFound(false);
                setCart([]);
                setPaymentMethod("Cash");
                setSaleDate(istToday());
                setComment("");
                setDiscountInput("");
                setPaymentProofFile(null);
                setPaymentProofPreview("");
                setPendingVariantProduct(null);
              }}
              className="border-2 border-blue-900 text-blue-900 font-semibold rounded-full py-3 transition-colors"
            >
              New Sale
            </button>

            <Link
              to="/admin/products"
              className="text-sm text-slate-500 text-center hover:underline"
            >
              Back to Products
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ===== Cart + checkout view =====
  return (
    <div className="p-6 max-w-lg mx-auto">
      <h2 className="text-xl font-bold text-slate-800 mb-4">POS Cart</h2>

      {cart.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-slate-500">
          Cart is empty. Scan a product's QR code to add it here.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-5 mb-5 space-y-4">
          {cart.map((item) => {
            const priceChanged =
              Math.abs(item.unitPrice - item.originalPrice) > 0.01;

            return (
              <div
                key={`${item.productId}::${item.size}`}
                className="border-b border-slate-100 pb-4 last:border-0 last:pb-0"
              >
                <div className="flex items-center gap-3">
                  <img
                    src={imgUrl(item.image)}
                    alt={item.name}
                    className="w-14 h-14 object-cover rounded-lg shrink-0"
                  />

                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-slate-800 truncate">
                      {item.name}
                      {item.size && (
                        <span className="text-slate-400 font-normal">
                          {" "}
                          — {item.size}
                        </span>
                      )}
                    </p>

                    <div className="flex items-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleQuantityChange(
                            item.productId,
                            item.size,
                            item.quantity - 1,
                          )
                        }
                        className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                      >
                        −
                      </button>
                      <span className="w-6 text-center text-sm">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleQuantityChange(
                            item.productId,
                            item.size,
                            item.quantity + 1,
                          )
                        }
                        className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                      >
                        +
                      </button>

                      <span className="text-slate-400 mx-1">×</span>
                      <input
                        type="number"
                        min="0"
                        value={item.unitPrice}
                        onChange={(e) =>
                          handlePriceChange(
                            item.productId,
                            item.size,
                            Number(e.target.value),
                          )
                        }
                        className="w-20 border border-slate-300 rounded px-1.5 py-0.5 text-sm"
                      />
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="font-semibold text-slate-800">
                      ₹{item.quantity * item.unitPrice}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleRemove(item.productId, item.size)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                {priceChanged && (
                  <div className="mt-2 pl-[68px]">
                    <input
                      type="text"
                      value={item.priceOverrideReason}
                      onChange={(e) =>
                        handlePriceReasonChange(
                          item.productId,
                          item.size,
                          e.target.value,
                        )
                      }
                      placeholder={`Reason for changing price from ₹${item.originalPrice} (required)`}
                      className="w-full border border-amber-300 bg-amber-50 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                )}
              </div>
            );
          })}

          <div className="pt-2 border-t border-slate-200 space-y-1">
            <div className="flex justify-between text-slate-600 text-sm">
              <span>Subtotal</span>
              <span>₹{cartTotal}</span>
            </div>

            {discountAmount > 0 && (
              <div className="flex justify-between text-green-600 text-sm">
                <span>Discount</span>
                <span>−₹{discountAmount}</span>
              </div>
            )}

            <div className="flex justify-between font-bold text-slate-900">
              <span>Total</span>
              <span>₹{finalAmount}</span>
            </div>
          </div>
        </div>
      )}

      {cart.length > 0 && (
        <form
          onSubmit={handleCheckout}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div>
            <label htmlFor="posPaymentMethod" className="block text-sm font-medium text-slate-700 mb-1">
              Payment Method
            </label>
            <select
              id="posPaymentMethod"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {POS_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {paymentLabel(method)}
                </option>
              ))}
            </select>
            {paymentMethod === "Credit" && (
              <p className="text-xs text-amber-700 mt-1">
                Nothing is counted as received. Record the payment later in Manage all sales.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="posSaleDate" className="block text-sm font-medium text-slate-700 mb-1">
              Sale Date
            </label>
            <input
              id="posSaleDate"
              type="date"
              required
              max={istToday()}
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="posDiscountAmount" className="block text-sm font-medium text-slate-700 mb-1">
              Discount Amount (optional)
            </label>
            <input
              id="posDiscountAmount"
              type="number"
              min="0"
              max={cartTotal}
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              placeholder="0"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {["UPI", "Card"].includes(paymentMethod) && (
            <div>
              <label htmlFor="posPaymentProof" className="block text-sm font-medium text-slate-700 mb-1">
                Payment Proof (optional)
              </label>
              <input
                id="posPaymentProof"
                type="file"
                accept="image/*"
                onChange={handlePaymentProofChange}
                className="w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 file:text-sm file:font-medium hover:file:bg-blue-100"
              />
              {paymentProofPreview && (
                <img
                  src={paymentProofPreview}
                  alt="Payment proof preview"
                  className="mt-2 h-24 rounded-lg border border-slate-200 object-cover"
                />
              )}
            </div>
          )}

          <div>
            <label htmlFor="posCustomerMobile" className="block text-sm font-medium text-slate-700 mb-1">
              Customer Mobile {paymentMethod === "Credit" ? "(required)" : "(optional)"}
            </label>
            <input
              id="posCustomerMobile"
              type="tel"
              maxLength={10}
              value={customerMobile}
              onChange={(e) => {
                setCustomerMobile(e.target.value.replace(/\D/g, "").slice(0, 10));
                setCustomerFound(false);
              }}
              onBlur={handleMobileBlur}
              placeholder="10-digit mobile number"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {lookingUp && (
              <p className="text-xs text-slate-400 mt-1">Checking...</p>
            )}
            {customerFound && (
              <p className="text-xs text-green-600 mt-1">
                Existing customer found — loyalty points will be added
              </p>
            )}
          </div>

          <div>
            <label htmlFor="posCustomerName" className="block text-sm font-medium text-slate-700 mb-1">
              Customer Name {paymentMethod === "Credit" ? "(required)" : "(optional)"}
            </label>
            <input
              id="posCustomerName"
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Walk-in customer"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="posComment" className="block text-sm font-medium text-slate-700 mb-1">
              Comment (optional)
            </label>
            <textarea
              id="posComment"
              rows={2}
              maxLength={500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="For your own record, not printed on the bill"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full py-3 transition-colors disabled:opacity-60"
          >
            {submitting ? "Recording Sale..." : `Complete Sale — ₹${finalAmount}`}
          </button>
        </form>
      )}

      <p className="text-center text-sm text-slate-400 mt-4">
        Scan another product's QR code to add it to this same cart.
      </p>

      {recentSales.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 mt-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-800">Recent Sales</h3>
            <Link
              to="/admin/pos/sales"
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Manage all sales →
            </Link>
          </div>

          <div className="space-y-3">
            {recentSales.map((s) => (
              <div
                key={s._id}
                className="flex items-center justify-between border-b border-slate-100 pb-3 last:border-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800">
                    ₹{s.totalAmount} · {paymentLabel(s.paymentMethod)}
                    {s.customerName && ` · ${s.customerName}`}
                  </p>
                  {!s.voided && s.outstandingAmount > 0 && (
                    <p className="text-xs font-medium text-red-600">₹{s.outstandingAmount} due</p>
                  )}
                  <p className="text-xs text-slate-400">
                    {new Date(s.createdAt).toLocaleString("en-IN")}
                    {s.soldBy?.name && ` · by ${s.soldBy.name}`}
                  </p>
                </div>

                {s.voided ? (
                  <span className="text-xs font-medium text-red-500 shrink-0 ml-2">
                    Voided
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleVoidSale(s._id)}
                    disabled={voidingId === s._id}
                    className="text-xs text-red-600 hover:underline shrink-0 ml-2 disabled:opacity-50"
                  >
                    {voidingId === s._id ? "Voiding..." : "Void"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminPOS;

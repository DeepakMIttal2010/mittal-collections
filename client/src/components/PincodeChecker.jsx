import { useEffect, useRef, useState } from "react";
import { FaTruck } from "react-icons/fa";

import { checkPincodeDelivery, recordDeliveryDemand } from "../services/deliveryService";
import { useLanguage } from "../context/LanguageContext";
import { buildDeliveryEnquiryUrl, needsDeliveryConfirmation, pinStatusFromResponse } from "../utils/whatsappEnquiry";
import WhatsAppEnquiry from "./WhatsAppEnquiry";

// demandSource ("product" | "header") + productId: when set, an
// "unavailable" answer is also noted for the admin Delivery Demand report
// (PR-B2). The shopper sees exactly the same result either way.
// enquiry ({ phone, items, source }): only the product page passes it. Where delivery can't be confirmed
// (a PIN outside UP, an ambiguous PIN, or a local-only product on a UP PIN outside the express area) the
// owner-approved delivery-confirmation enquiry replaces the red message (2026-12-16); without a configured
// WhatsApp number the red message stays.
// onStatusChange(status | null): lets the product page's green WhatsApp button follow this PIN check
// ("serviceable" / "not_serviceable" / "unknown"; null when the PIN is being edited). Header's checker
// passes neither, so it behaves exactly as before.
function PincodeChecker({ localDeliveryOnly = false, demandSource = null, productId = null, enquiry = null, onStatusChange = null }) {
  const { t } = useLanguage();
  const [pincode, setPincode] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState(null);
  // Stale-answer guard: only the newest check for the PIN now in the field may change the screen.
  const latestRequest = useRef(0);
  const currentPin = useRef("");

  // Unmount: any answer still pending must not update state.
  useEffect(() => () => { latestRequest.current = -1; }, []);

  useEffect(() => {
    if (!onStatusChange) return;
    onStatusChange(result?.status ? { pincode: result.pincode, status: result.status } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const handleCheck = async () => {
    const checkedPin = pincode;
    const requestId = ++latestRequest.current;
    if (!/^\d{6}$/.test(checkedPin)) {
      setChecking(false);
      setResult({ type: "invalid" });
      return;
    }

    setChecking(true);
    const response = await checkPincodeDelivery(checkedPin);
    // Ignore an answer for an older request, an edited PIN, or an unmounted component.
    if (requestId !== latestRequest.current || checkedPin !== currentPin.current) return;
    setChecking(false);

    const status = pinStatusFromResponse(response, { localDeliveryOnly });
    // Delivery-confirmation enquiry: which answers get it, and the location for its message.
    const confirm = needsDeliveryConfirmation(response, { localDeliveryOnly });
    const place = { district: response.district, state: response.state };

    if (!response.success) {
      setResult({ type: "error", status, pincode });
    } else if (response.deliverable === false && response.reason !== "invalid") {
      // Outside the delivery area (UP-only for now), or not verifiable
      // right now — the server's own message says which.
      if (demandSource) recordDeliveryDemand({ pincode, source: demandSource, productId });
      setResult({
        type: "unavailable",
        en: response.message,
        hi: response.messageHi || response.message,
        reason: response.reason,
        status,
        pincode,
        confirm,
        ...place,
      });
    } else if (!response.found || response.deliverable === false) {
      setResult({ type: "invalid", status, pincode });
    } else if (response.fastDelivery) {
      setResult({ type: "fast", areaName: response.areaName, status, pincode });
    } else {
      setResult({ type: "standard", status, pincode, confirm, ...place });
    }
  };

  const showEnquiry = Boolean(
    result?.confirm &&
      enquiry &&
      buildDeliveryEnquiryUrl({ phone: enquiry.phone, items: enquiry.items, pincode: result.pincode }),
  );

  return (
    <div className="mb-4">
      <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700 mb-2">
        <FaTruck className="text-slate-400" />
        {t("Check delivery at your pincode", "अपने पिनकोड पर डिलीवरी जांचें")}
      </div>

      {localDeliveryOnly && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-2">
          {t(
            "Delivery not available in all areas",
            "डिलीवरी सभी क्षेत्रों में उपलब्ध नहीं है",
          )}
        </p>
      )}

      <div className="flex gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={pincode}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "");
            currentPin.current = digits;
            latestRequest.current++; // invalidates any check still in flight
            setChecking(false);
            setPincode(digits);
            setResult(null);
            if (onStatusChange) onStatusChange(null); // verified status cleared at once
          }}
          onKeyDown={(e) => e.key === "Enter" && handleCheck()}
          placeholder={t("Enter pincode", "पिनकोड डालें")}
          className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="button"
          onClick={handleCheck}
          disabled={checking || pincode.length !== 6}
          className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {checking ? "..." : t("Check", "जांचें")}
        </button>
      </div>

      {result?.type === "fast" && (
        <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2 mt-2">
          {t(
            `✅ Eligible for 24-Hour Express Delivery — ${result.areaName}`,
            `✅ 24 घंटे में एक्सप्रेस डिलीवरी के लिए योग्य — ${result.areaName}`,
          )}
        </p>
      )}

      {result?.type === "standard" && localDeliveryOnly && !showEnquiry && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mt-2">
          {t(
            "Sorry, this item can't be delivered to your area",
            "क्षमा करें, यह उत्पाद आपके क्षेत्र में डिलीवर नहीं हो सकता",
          )}
        </p>
      )}

      {result?.type === "standard" && !localDeliveryOnly && (
        <p className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mt-2">
          {t(
            "Delivery available at this PIN code",
            "इस PIN code पर डिलीवरी उपलब्ध है",
          )}
        </p>
      )}

      {result?.type === "unavailable" && !showEnquiry && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mt-2">
          {t(result.en, result.hi)}
        </p>
      )}

      {showEnquiry && (
        <WhatsAppEnquiry
          phone={enquiry.phone}
          items={enquiry.items}
          pincode={result.pincode}
          district={result.district}
          state={result.state}
          source={enquiry.source}
        />
      )}

      {result?.type === "invalid" && (
        <p className="text-xs text-red-600 mt-1.5">
          {t("That doesn't look like a valid pincode", "यह एक मान्य पिनकोड नहीं लगता")}
        </p>
      )}

      {result?.type === "error" && (
        <p className="text-xs text-red-600 mt-1.5">
          {t("Couldn't check right now — please try again", "अभी जांच नहीं हो पाई — कृपया फिर से कोशिश करें")}
        </p>
      )}
    </div>
  );
}

export default PincodeChecker;

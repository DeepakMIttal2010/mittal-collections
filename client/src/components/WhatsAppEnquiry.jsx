import { FaWhatsapp } from "react-icons/fa";

import { useLanguage } from "../context/LanguageContext";
import { trackWhatsAppEnquiryClick } from "../utils/analytics";
import { DELIVERY_ENQUIRY_TEXT, buildDeliveryEnquiryUrl } from "../utils/whatsappEnquiry";

// Delivery-confirmation enquiry (2026-12-16, owner-approved wording). Shown where the site can't confirm
// delivery: a PIN outside UP, a PIN whose state is ambiguous, or a local-only product on a UP PIN outside
// the express area (PincodeChecker and Checkout decide, see needsDeliveryConfirmation). It is NOT an order
// path: the delivery gate (server and Place Order) is unchanged, and the disclaimer next to the button says
// an enquiry does not confirm delivery. WhatsApp opens with a pre-filled message; nothing is sent until
// the customer presses Send. GA4 receives only `source` and `language`.
//
// Renders nothing without a configured number, a valid PIN or a product -- the caller then keeps its own
// message (nothing is invented).
function WhatsAppEnquiry({ phone, items, pincode, district, state, source }) {
  const { t, language } = useLanguage();
  const lang = language === "hi" ? "hi" : "en";
  const href = buildDeliveryEnquiryUrl({ phone, items, pincode, district, state, language: lang });
  if (!href) return null;
  const copy = DELIVERY_ENQUIRY_TEXT[lang];

  return (
    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-slate-700">
      <p>{copy.message}</p>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackWhatsAppEnquiryClick(source, lang)}
        className="mt-3 flex items-center justify-center gap-2 w-full bg-[#25D366] hover:bg-[#1ebe5a] text-white font-semibold rounded-full px-5 py-3"
      >
        <FaWhatsapp />
        {copy.button}
      </a>
      <p className="mt-2 text-xs font-medium text-slate-700">{copy.disclaimer}</p>
      <p className="mt-2 text-xs text-slate-500">
        {t(
          "WhatsApp will open with a pre-filled message. Your message will be sent only when you press Send. If you send it, your WhatsApp profile and phone number will be visible to Mittal Collections. We will use your message to respond to this enquiry.",
          "WhatsApp एक पहले से भरे संदेश के साथ खुलेगा। आपका संदेश तभी भेजा जाएगा जब आप Send दबाएँगे। अगर आप इसे भेजते हैं, तो आपकी WhatsApp प्रोफ़ाइल और फ़ोन नंबर Mittal Collections को दिखेगा। हम आपके संदेश का उपयोग इसी पूछताछ का जवाब देने के लिए करेंगे।",
        )}
      </p>
    </div>
  );
}

export default WhatsAppEnquiry;

import { FaWhatsapp } from "react-icons/fa";

import { useLanguage } from "../context/LanguageContext";
import { trackWhatsAppEnquiryClick } from "../utils/analytics";
import { buildEnquiryUrl } from "../utils/whatsappEnquiry";

// Shown under the existing red "we deliver only within Uttar Pradesh" message when the PIN is blocked
// by the UP-only gate (reason not_serviceable). It is NOT an order path: it only lets the customer ask
// about the product on WhatsApp, and it says so. The link opens WhatsApp with a pre-filled message;
// nothing is sent until the customer presses Send. `source` is the only thing GA4 receives.
function WhatsAppEnquiry({ phone, items, pincode, source }) {
  const { t } = useLanguage();
  const href = buildEnquiryUrl({ phone, items, pincode });

  if (!href) return null;

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700">
      <p>
        {t(
          "Have a question about this product? Message us on WhatsApp. We can help with product information, but this chat does not confirm delivery outside Uttar Pradesh.",
          "इस प्रोडक्ट के बारे में कोई सवाल है? WhatsApp पर हमें संदेश भेजें। हम प्रोडक्ट की जानकारी देने में मदद कर सकते हैं। इस बातचीत से उत्तर प्रदेश के बाहर डिलीवरी की पुष्टि नहीं होती।",
        )}
      </p>

      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackWhatsAppEnquiryClick(source)}
        className="mt-3 flex items-center justify-center gap-2 w-full bg-[#25D366] hover:bg-[#1ebe5a] text-white font-semibold rounded-full px-5 py-3"
      >
        <FaWhatsapp />
        {t("Ask about this product on WhatsApp", "WhatsApp पर प्रोडक्ट के बारे में पूछें")}
      </a>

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

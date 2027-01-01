import { FaWhatsapp } from "react-icons/fa6";
import { useLanguage } from "../context/LanguageContext";
import { buildBulkEnquiryUrl } from "../utils/bulkEnquiry";
import { trackWhatsAppEnquiryClick } from "../utils/analytics";

const HEADING = {
  donation: ["Need blankets in bulk for donation or distribution?", "दान या वितरण के लिए कंबल अधिक मात्रा में चाहिए?"],
  gifting: ["Need bedsheets in bulk for gifting?", "गिफ्ट देने के लिए बेडशीट अधिक मात्रा में चाहिए?"],
  comforter: ["Need comforters in bulk?", "कंफर्टर अधिक मात्रा में चाहिए?"],
};

// kind: see utils/bulkEnquiry.js; null renders nothing. source: the GA4 name of this place.
// compact: smaller on phones only, for places above the products.
// Shown even when the product is out of stock: a bulk order is arranged by talking to the shop.
function BulkEnquiryBox({ kind, label, name, url, phone, source, compact = false }) {
  const { t } = useLanguage();
  const href = buildBulkEnquiryUrl({ phone, kind, label, name, url });
  if (!href) return null;

  return (
    <div data-testid="bulk-enquiry" className={`mt-4 rounded-xl bg-[#e9fbef] border border-[#25D366]/30 ${compact ? "p-3 sm:p-4" : "p-4"}`}>
      <p className="font-semibold text-slate-800">
        {t(...HEADING[kind])}
      </p>
      {compact && (
        <p className="sm:hidden text-sm text-slate-700">
          {t("WhatsApp us for bulk rate and availability.", "बल्क रेट और उपलब्धता के लिए WhatsApp करें।")}
        </p>
      )}
      <p className={`text-sm text-slate-700 mt-1 ${compact ? "hidden sm:block" : ""}`}>
        {t(
          "Bulk orders may be available in assorted colours and designs. Contact us on WhatsApp for bulk pricing, quantity and availability.",
          "बल्क ऑर्डर में अलग-अलग रंग और डिज़ाइन मिल सकते हैं। बल्क रेट, मात्रा और उपलब्धता के लिए WhatsApp करें।",
        )}
      </p>
      <a
        href={href}
        onClick={() => trackWhatsAppEnquiryClick(source)}
        target="_blank"
        rel="noopener noreferrer"
        className={`flex items-center justify-center gap-2 w-full border-2 border-[#128C7E] text-[#0b6b60] bg-white hover:bg-[#dcf8e6] font-semibold rounded-full px-6 transition-colors ${compact ? "min-h-11 py-1.5 mt-2 sm:py-2.5 sm:mt-3" : "py-2.5 mt-3"}`}
      >
        <FaWhatsapp />
        {t("Bulk order on WhatsApp", "WhatsApp पर बल्क ऑर्डर करें")}
      </a>
    </div>
  );
}

export default BulkEnquiryBox;

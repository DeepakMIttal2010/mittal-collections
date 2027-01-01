import { FaWhatsapp } from "react-icons/fa6";
import { useLanguage } from "../context/LanguageContext";
import { buildBulkEnquiryUrl } from "../utils/bulkEnquiry";
import { trackWhatsAppEnquiryClick } from "../utils/analytics";
import { BULK_PHOTOS } from "../data/bulkPhotos";
import BulkCard from "./BulkCard";

const HEADING = {
  donation: ["Need blankets in bulk for donation or distribution?", "दान या वितरण के लिए कंबल अधिक मात्रा में चाहिए?"],
  gifting: ["Need bedsheets in bulk for gifting?", "गिफ्ट देने के लिए बेडशीट अधिक मात्रा में चाहिए?"],
  quilt: ["Need quilts in bulk?", "रजाई अधिक मात्रा में चाहिए?"],
  bedsheet: ["Need bedsheets in bulk?", "बेडशीट अधिक मात्रा में चाहिए?"],
  comforter: ["Need comforters in bulk?", "कंफर्टर अधिक मात्रा में चाहिए?"],
};

// kind: see utils/bulkEnquiry.js; null renders nothing. source: the GA4 name of this place.
// compact: a small photo card for the category pages, above the products.
// Shown even when the product is out of stock: a bulk order is arranged by talking to the shop.
function BulkEnquiryBox({ kind, label, name, url, phone, source, compact = false }) {
  const { t } = useLanguage();
  const href = buildBulkEnquiryUrl({ phone, kind, label, name, url });
  if (!href) return null;

  const onClick = () => trackWhatsAppEnquiryClick(source);

  if (compact)
    return (
      <BulkCard
        data-testid="bulk-enquiry"
        photo={BULK_PHOTOS[kind]}
        heading={t(...HEADING[kind])}
        text={t("WhatsApp us for bulk rate and availability.", "बल्क रेट और उपलब्धता के लिए WhatsApp करें।")}
        href={href}
        onClick={onClick}
      />
    );

  return (
    <div data-testid="bulk-enquiry" className="mt-4 rounded-xl bg-[#e9fbef] border border-[#25D366]/30 p-4">
      <p className="font-semibold text-slate-800">
        {t(...HEADING[kind])}
      </p>
      <p className="text-sm text-slate-700 mt-1">
        {t(
          "Bulk orders may be available in assorted colours and designs. Contact us on WhatsApp for bulk pricing, quantity and availability.",
          "बल्क ऑर्डर में अलग-अलग रंग और डिज़ाइन मिल सकते हैं। बल्क रेट, मात्रा और उपलब्धता के लिए WhatsApp करें।",
        )}
      </p>
      <a
        href={href}
        onClick={onClick}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-center gap-2 w-full border-2 border-[#128C7E] text-[#0b6b60] bg-white hover:bg-[#dcf8e6] font-semibold rounded-full px-6 py-2.5 mt-3 transition-colors"
      >
        <FaWhatsapp />
        {t("Bulk order on WhatsApp", "WhatsApp पर बल्क ऑर्डर करें")}
      </a>
    </div>
  );
}

export default BulkEnquiryBox;

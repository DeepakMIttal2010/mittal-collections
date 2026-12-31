import { FaWhatsapp } from "react-icons/fa6";
import { useLanguage } from "../context/LanguageContext";
import { buildBulkEnquiryUrl, isBulkEnquiryProduct } from "../utils/bulkEnquiry";
import { trackWhatsAppEnquiryClick } from "../utils/analytics";

// Shown even when the product is out of stock: a bulk order is arranged by talking to the shop.
function BulkEnquiryBox({ product, phone, url }) {
  const { t } = useLanguage();
  if (!isBulkEnquiryProduct(product)) return null;
  const href = buildBulkEnquiryUrl({ phone, name: t(product.name, product.nameHi), url });
  if (!href) return null;

  return (
    <div data-testid="bulk-enquiry" className="mt-4 p-4 rounded-xl bg-[#e9fbef] border border-[#25D366]/30">
      <p className="font-semibold text-slate-800">
        {t("Need blankets in bulk for donation or distribution?", "दान या वितरण के लिए कंबल अधिक मात्रा में चाहिए?")}
      </p>
      <p className="text-sm text-slate-700 mt-1">
        {t(
          "Bulk orders may be available in assorted colours and designs. Contact us on WhatsApp for bulk pricing, quantity and availability.",
          "बल्क ऑर्डर में अलग-अलग रंग और डिज़ाइन मिल सकते हैं। बल्क रेट, मात्रा और उपलब्धता के लिए WhatsApp करें।",
        )}
      </p>
      <a
        href={href}
        onClick={() => trackWhatsAppEnquiryClick("bulk_blanket")}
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

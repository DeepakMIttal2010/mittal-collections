import { FaWhatsapp } from "react-icons/fa6";
import { useLanguage } from "../context/LanguageContext";
import { buildBulkEnquiryUrl } from "../utils/bulkEnquiry";
import { trackWhatsAppEnquiryClick } from "../utils/analytics";
import bedsheetPack from "../assets/bulk/bedsheet-gift-pack.webp";
import comforter from "../assets/bulk/reversible-comforter.webp";

const HEADING = {
  donation: ["Need blankets in bulk for donation or distribution?", "दान या वितरण के लिए कंबल अधिक मात्रा में चाहिए?"],
  gifting: ["Need bedsheets in bulk for gifting?", "गिफ्ट देने के लिए बेडशीट अधिक मात्रा में चाहिए?"],
  comforter: ["Need comforters in bulk?", "कंफर्टर अधिक मात्रा में चाहिए?"],
};

// Our own product photos, copied here so that removing a product never breaks the card.
const PHOTO = {
  gifting: [bedsheetPack, "Bedsheet set in its gift pack", "गिफ्ट पैक में बेडशीट सेट"],
  comforter: [comforter, "Comforter showing both sides", "कंफर्टर के दोनों साइड"],
};

// kind: see utils/bulkEnquiry.js; null renders nothing. source: the GA4 name of this place.
// compact: a small photo card for the category pages, above the products; the short text is left out on phones.
// Shown even when the product is out of stock: a bulk order is arranged by talking to the shop.
function BulkEnquiryBox({ kind, label, name, url, phone, source, compact = false }) {
  const { t } = useLanguage();
  const href = buildBulkEnquiryUrl({ phone, kind, label, name, url });
  if (!href) return null;

  const button = (className) => (
    <a
      href={href}
      onClick={() => trackWhatsAppEnquiryClick(source)}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex items-center justify-center gap-2 w-full font-semibold rounded-full transition-colors ${className}`}
    >
      <FaWhatsapp className="shrink-0" />
      {t("Bulk order on WhatsApp", "WhatsApp पर बल्क ऑर्डर करें")}
    </a>
  );

  if (compact) {
    const photo = PHOTO[kind]; // a kind without a photo still gets its card
    return (
      <div data-testid="bulk-enquiry" className="flex items-center gap-3 rounded-xl bg-[#e9fbef] border border-[#25D366]/30 p-3">
        {photo && (
          <img src={photo[0]} alt={t(photo[1], photo[2])} width="320" height="320" className="w-16 h-16 sm:w-28 sm:h-28 shrink-0 rounded-lg object-cover" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-800 leading-snug">{t(...HEADING[kind])}</p>
          <p className="hidden sm:block text-sm text-slate-700">
            {t("WhatsApp us for bulk rate and availability.", "बल्क रेट और उपलब्धता के लिए WhatsApp करें।")}
          </p>
          {button("min-h-11 mt-2 px-2 py-1.5 text-sm bg-[#0b6b60] hover:bg-[#095a51] text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b6b60]")}
        </div>
      </div>
    );
  }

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
      {button("border-2 border-[#128C7E] text-[#0b6b60] bg-white hover:bg-[#dcf8e6] px-6 py-2.5 mt-3")}
    </div>
  );
}

export default BulkEnquiryBox;

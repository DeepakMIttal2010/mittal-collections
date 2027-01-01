import { FaWhatsapp } from "react-icons/fa6";
import { useLanguage } from "../context/LanguageContext";

// The small photo card for bulk orders, above the products. photo: [src, alt, altHi] or undefined.
// The text is left out on phones. Without href the card is drawn with a button that is not a link (it
// holds the space on the Gifting page while the shop phone loads).
function BulkCard({ photo, heading, text, href, onClick, className = "", ...rest }) {
  const { t } = useLanguage();
  const Button = href ? "a" : "span";

  return (
    <div className={`flex items-center gap-3 rounded-xl bg-[#e9fbef] border border-[#25D366]/30 p-3 ${className}`} {...rest}>
      {photo && (
        <img src={photo[0]} alt={t(photo[1], photo[2])} width="320" height="320" className="w-16 h-16 sm:w-28 sm:h-28 shrink-0 rounded-lg object-cover" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-800 leading-snug">{heading}</p>
        <p className="hidden sm:block text-sm text-slate-700">{text}</p>
        <Button
          {...(href ? { href, onClick, target: "_blank", rel: "noopener noreferrer" } : {})}
          className="flex items-center justify-center gap-2 w-full min-h-11 mt-2 px-2 py-1.5 text-sm font-semibold rounded-full bg-[#0b6b60] hover:bg-[#095a51] text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b6b60]"
        >
          <FaWhatsapp className="shrink-0" />
          {t("Bulk order on WhatsApp", "WhatsApp पर बल्क ऑर्डर करें")}
        </Button>
      </div>
    </div>
  );
}

export default BulkCard;

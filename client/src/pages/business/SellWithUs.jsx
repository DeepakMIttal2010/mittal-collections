import Seo from "../../components/Seo";
import Breadcrumbs from "../../components/Breadcrumbs";
import BusinessEnquiryForm from "../../components/business/BusinessEnquiryForm";
import { SITE_URL } from "../../utils/siteUrl";
import { buildBreadcrumbJsonLd } from "../../utils/breadcrumbJsonLd";
import { useLanguage } from "../../context/LanguageContext";
import { ENQUIRY_TYPES } from "../../config/businessConfig";

function SellWithUs() {
  const { t } = useLanguage();

  const crumbs = [
    { name: "Home", path: "/" },
    { name: "For Businesses", path: "/business" },
    { name: "Sell With Us" },
  ];

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "Sell on Mittal Collections - Seller Interest",
      url: `${SITE_URL}/business/sell-with-us`,
      publisher: { "@type": "Organization", name: "Mittal Collections", url: SITE_URL },
    },
    buildBreadcrumbJsonLd(crumbs),
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 pt-12 pb-20">
      <Seo
        title="Sell Products Online - Seller Interest"
        description="Have products to sell? Register your interest in selling on the upcoming Mittal Collections marketplace. We are currently collecting enquiries only."
        url={`${SITE_URL}/business/sell-with-us`}
        jsonLd={jsonLd}
      />
      <Breadcrumbs items={crumbs} />

      <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-3">
        {t("Sell on Mittal Collections", "Mittal Collections पर बेचें")}
      </h1>
      <p className="text-slate-600 mb-4">
        {t(
          "Register your interest in becoming a seller on our upcoming marketplace.",
          "हमारे आने वाले मार्केटप्लेस पर सेलर बनने में अपनी रुचि दर्ज करें।",
        )}
      </p>
      <div role="note" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 mb-8">
        {t(
          "Please note: the marketplace is not open yet and you cannot list products today. We are only collecting enquiries. We will contact you when seller onboarding begins.",
          "कृपया ध्यान दें: मार्केटप्लेस अभी शुरू नहीं हुआ है और आज प्रोडक्ट लिस्ट नहीं किए जा सकते। हम सिर्फ़ पूछताछ ले रहे हैं। सेलर ऑनबोर्डिंग शुरू होने पर हम आपसे संपर्क करेंगे।",
        )}
      </div>

      <BusinessEnquiryForm lockedType={ENQUIRY_TYPES.SELLER} />
    </div>
  );
}

export default SellWithUs;

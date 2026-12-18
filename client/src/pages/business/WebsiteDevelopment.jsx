import Seo from "../../components/Seo";
import Breadcrumbs from "../../components/Breadcrumbs";
import BusinessEnquiryForm from "../../components/business/BusinessEnquiryForm";
import { SITE_URL } from "../../utils/siteUrl";
import { buildBreadcrumbJsonLd } from "../../utils/breadcrumbJsonLd";
import { useLanguage } from "../../context/LanguageContext";
import { ENQUIRY_TYPES } from "../../config/businessConfig";

function WebsiteDevelopment() {
  const { t } = useLanguage();

  const crumbs = [
    { name: "Home", path: "/" },
    { name: "For Businesses", path: "/business" },
    { name: "Website Development" },
  ];

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: "E-Commerce Website Development",
      serviceType: "E-commerce website development",
      areaServed: { "@type": "Country", name: "India" },
      provider: { "@type": "Organization", name: "Mittal Collections", url: SITE_URL },
      url: `${SITE_URL}/business/website-development`,
    },
    buildBreadcrumbJsonLd(crumbs),
  ];

  const points = [
    t("An online store for your products, designed for mobile phones", "आपके प्रोडक्ट के लिए ऑनलाइन स्टोर, मोबाइल के लिए बना हुआ"),
    t("Product catalogue, cart and order enquiries", "प्रोडक्ट कैटलॉग, कार्ट और ऑर्डर पूछताछ"),
    t("Your own brand name and logo", "आपका अपना ब्रांड नाम और लोगो"),
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 pt-12 pb-20">
      <Seo
        title="E-Commerce Website Development India"
        description="Get an online store built for your small business in India. Share your products and requirements and get a website development quote."
        url={`${SITE_URL}/business/website-development`}
        jsonLd={jsonLd}
      />
      <Breadcrumbs items={crumbs} />

      <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-3">
        {t("Build Your Own Online Store", "अपना खुद का ऑनलाइन स्टोर बनाएं")}
      </h1>
      <p className="text-slate-600 mb-6">
        {t(
          "Tell us about your business and what you need. We will review your requirements and send you a quote. The scope and cost depend on your requirements.",
          "अपने बिज़नेस और ज़रूरतों के बारे में बताएं। हम आपकी ज़रूरतें देखकर कोटेशन भेजेंगे। दायरा और खर्च आपकी ज़रूरतों पर निर्भर करता है।",
        )}
      </p>

      <h2 className="text-lg font-semibold text-slate-900 mb-2">
        {t("What an online store can include", "ऑनलाइन स्टोर में क्या हो सकता है")}
      </h2>
      <ul className="list-disc pl-5 space-y-1 text-slate-700 mb-10">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>

      <h2 className="text-2xl font-semibold text-slate-900 mb-4">
        {t("Get a Website Development Quote", "वेबसाइट डेवलपमेंट कोटेशन पाएं")}
      </h2>
      <BusinessEnquiryForm lockedType={ENQUIRY_TYPES.WEBSITE} />
    </div>
  );
}

export default WebsiteDevelopment;

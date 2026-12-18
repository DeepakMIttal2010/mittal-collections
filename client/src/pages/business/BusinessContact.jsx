import Seo from "../../components/Seo";
import Breadcrumbs from "../../components/Breadcrumbs";
import BusinessEnquiryForm from "../../components/business/BusinessEnquiryForm";
import { SITE_URL } from "../../utils/siteUrl";
import { buildBreadcrumbJsonLd } from "../../utils/breadcrumbJsonLd";
import { useLanguage } from "../../context/LanguageContext";

function BusinessContact() {
  const { t } = useLanguage();

  const crumbs = [
    { name: "Home", path: "/" },
    { name: "For Businesses", path: "/business" },
    { name: "Contact" },
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 pt-12 pb-20">
      <Seo
        title="Business Enquiry - Online Store Help"
        description="Send an enquiry about an e-commerce website for your business or selling on Mittal Collections. Serving businesses across India."
        url={`${SITE_URL}/business/contact`}
        jsonLd={buildBreadcrumbJsonLd(crumbs)}
      />
      <Breadcrumbs items={crumbs} />

      <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-3">
        {t("Business Enquiry", "बिज़नेस पूछताछ")}
      </h1>
      <p className="text-slate-600 mb-8">
        {t(
          "Tell us about your business. We will get in touch with you.",
          "अपने बिज़नेस के बारे में बताएं। हम आपसे संपर्क करेंगे।",
        )}
      </p>

      <BusinessEnquiryForm />
    </div>
  );
}

export default BusinessContact;

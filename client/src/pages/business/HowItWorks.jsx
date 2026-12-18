import { Link } from "react-router-dom";

import Seo from "../../components/Seo";
import Breadcrumbs from "../../components/Breadcrumbs";
import { SITE_URL } from "../../utils/siteUrl";
import { buildBreadcrumbJsonLd } from "../../utils/breadcrumbJsonLd";
import { useLanguage } from "../../context/LanguageContext";

function HowItWorks() {
  const { t } = useLanguage();

  const crumbs = [
    { name: "Home", path: "/" },
    { name: "For Businesses", path: "/business" },
    { name: "How It Works" },
  ];

  const steps = [
    [t("Send an enquiry", "पूछताछ भेजें"), t("Fill in the short form with your business details.", "छोटे फ़ॉर्म में अपने बिज़नेस की जानकारी भरें।")],
    [t("We get in touch", "हम संपर्क करेंगे"), t("Our team calls or messages you to understand what you need.", "हमारी टीम कॉल या मैसेज करके आपकी ज़रूरत समझेगी।")],
    [t("Requirements discussed", "ज़रूरतों पर बात"), t("For a website, we discuss your requirements and share a quote. For selling, we note your interest.", "वेबसाइट के लिए ज़रूरतों पर बात करके कोटेशन भेजेंगे। बेचने के लिए आपकी रुचि दर्ज करेंगे।")],
    [t("You decide", "फ़ैसला आपका"), t("There is no obligation. You go ahead only if you are happy.", "कोई बाध्यता नहीं है। आप तभी आगे बढ़ें जब आप संतुष्ट हों।")],
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 pt-12 pb-20">
      <Seo
        title="How It Works - Online Business Solutions"
        description="How Mittal Collections helps small businesses in India get online: send an enquiry, discuss your requirements and get a quote."
        url={`${SITE_URL}/business/how-it-works`}
        jsonLd={buildBreadcrumbJsonLd(crumbs)}
      />
      <Breadcrumbs items={crumbs} />

      <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-8">
        {t("How It Works", "यह कैसे काम करता है")}
      </h1>

      <ol className="space-y-6 mb-10">
        {steps.map(([title, text], i) => (
          <li key={i} className="flex gap-4">
            <span className="flex-none w-9 h-9 rounded-full bg-blue-900 text-white font-semibold flex items-center justify-center" aria-hidden="true">
              {i + 1}
            </span>
            <div>
              <h2 className="font-semibold text-slate-900">{title}</h2>
              <p className="text-slate-600">{text}</p>
            </div>
          </li>
        ))}
      </ol>

      <Link
        to="/business/contact"
        className="inline-block bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-8 py-3.5 transition-colors"
      >
        {t("Send an Enquiry", "पूछताछ भेजें")}
      </Link>
    </div>
  );
}

export default HowItWorks;

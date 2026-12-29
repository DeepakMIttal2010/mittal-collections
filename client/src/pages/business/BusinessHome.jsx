import { Link } from "react-router-dom";

import Seo from "../../components/Seo";
import { SITE_URL } from "../../utils/siteUrl";
import { buildBreadcrumbJsonLd } from "../../utils/breadcrumbJsonLd";
import { useLanguage } from "../../context/LanguageContext";

function BusinessHome() {
  const { t, language } = useLanguage();

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "Take Your Business Online",
      url: `${SITE_URL}/business`,
      description:
        "E-commerce website development and seller interest registration for small and medium businesses across India.",
      publisher: { "@type": "Organization", name: "Mittal Collections", url: SITE_URL },
    },
    buildBreadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "For Businesses" }]),
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 pt-14 pb-20">
      <Seo
        title="Take Your Business Online"
        description="Start selling online. Get an e-commerce website for your small business or register interest in selling on Mittal Collections. Serving businesses across India."
        url={`${SITE_URL}/business`}
        jsonLd={jsonLd}
      />

      <h1 className="text-4xl md:text-5xl font-bold text-slate-900 mb-4">
        {t("Take Your Business Online!", "अपने बिज़नेस को ऑनलाइन ले जाएं!")}
      </h1>
      <p className="text-lg text-slate-600 mb-10 max-w-2xl">
        {t(
          "Want to start your business online? Mittal Collections can help small and medium businesses across India.",
          "अपना बिज़नेस ऑनलाइन शुरू करना चाहते हैं? Mittal Collections आपकी मदद कर सकता है।",
        )}
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-200 p-6 flex flex-col">
          <h2 className="text-2xl font-semibold text-slate-900 mb-2">
            {t("Build Your Own Online Store", "अपना खुद का ऑनलाइन स्टोर बनाएं")}
          </h2>
          <p className="text-slate-600 mb-6 flex-1">
            {t(
              "Get your own professional e-commerce website and start selling online.",
              "अपनी प्रोफेशनल ई-कॉमर्स वेबसाइट बनवाएं और ऑनलाइन बेचना शुरू करें।",
            )}
          </p>
          <Link
            to="/business/website-development"
            className="inline-block text-center bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-6 py-3 transition-colors"
          >
            {t("Get Website Development Quote", "वेबसाइट डेवलपमेंट कोटेशन पाएं")}
          </Link>
        </section>

        <section className="rounded-2xl border border-slate-200 p-6 flex flex-col">
          <h2 className="text-2xl font-semibold text-slate-900 mb-2">
            {t("Sell on Mittal Collections", "Mittal Collections पर बेचें")}
          </h2>
          <p className="text-slate-600 mb-3">
            {t(
              "Have products to sell? Register your interest in becoming a seller on our upcoming marketplace.",
              "बेचने के लिए प्रोडक्ट हैं? हमारे आने वाले मार्केटप्लेस पर सेलर बनने में अपनी रुचि दर्ज करें।",
            )}
          </p>
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-6 flex-1">
            {t(
              "Seller onboarding is currently only taking enquiries. The marketplace is not open yet; we will tell you when it is.",
              "सेलर ऑनबोर्डिंग अभी सिर्फ़ पूछताछ ले रही है। मार्केटप्लेस अभी शुरू नहीं हुआ है; शुरू होने पर हम आपको बताएंगे।",
            )}
          </p>
          <Link
            to="/business/sell-with-us"
            className="inline-block text-center bg-white hover:bg-slate-50 text-blue-900 border-2 border-blue-900 font-semibold rounded-full px-6 py-3 transition-colors"
          >
            {t("Become a Seller / Submit Interest", "सेलर बनें / रुचि दर्ज करें")}
          </Link>
        </section>

        <section className="rounded-2xl border border-slate-200 p-6 flex flex-col md:col-span-2">
          <h2 className="text-2xl font-semibold text-slate-900 mb-2">
            {t("Accounting & Bookkeeping Services", "अकाउंटिंग और बुककीपिंग सर्विसेज़")}
          </h2>
          <p className="text-slate-600 mb-6">
            {t(
              "Bookkeeping, Tally Prime support and monthly reports for traders, retailers and small businesses.",
              "ट्रेडर, रिटेलर और छोटे बिज़नेस के लिए बुककीपिंग, Tally Prime सपोर्ट और मंथली रिपोर्ट।",
            )}
          </p>
          <Link
            to={language === "hi" ? "/hi/accounting-services" : "/accounting-services"}
            reloadDocument // no Meta Pixel there, see index.html
            className="inline-block self-start text-center bg-white hover:bg-slate-50 text-blue-900 border-2 border-blue-900 font-semibold rounded-full px-6 py-3 transition-colors"
          >
            {t("Explore Accounting Services", "अकाउंटिंग सर्विसेज़ देखें")}
          </Link>
        </section>
      </div>

      <p className="mt-10 text-slate-600">
        <Link to="/business/how-it-works" className="underline text-blue-900">
          {t("How it works", "यह कैसे काम करता है")}
        </Link>
        {" · "}
        <Link to="/business/contact" className="underline text-blue-900">
          {t("Contact us about your business", "अपने बिज़नेस के बारे में संपर्क करें")}
        </Link>
      </p>
    </div>
  );
}

export default BusinessHome;

import { useEffect, useState } from "react";

import Seo from "../components/Seo";
import { SITE_PRIVACY_POLICY_PATH } from "../config/acPaths";
import { useLanguage } from "../context/LanguageContext";
import { getPageBySlug } from "../services/pageService";
import { SITE_URL } from "../utils/siteUrl";
import { truncateAtWordBoundary } from "../utils/truncateMetaDescription";

const SLUG = SITE_PRIVACY_POLICY_PATH.split("/").pop();

// The CMS text has no markup: a heading is a short one-line block that is not a sentence
// ("What we collect"). A colon rules out "Last updated: ...".
const isHeading = (block) => block.length <= 60 && !/[\n:.।]/.test(block);

// The website's privacy policy inside the Accounting layout. The text is exactly the CMS record behind
// /policies/privacy-policy (nothing accounting-specific is added here), so that URL stays the canonical.
// The language toggle switches the text; like the other policies there is no separate /hi URL.
function AcPrivacyPolicy() {
  const { t, language } = useLanguage();
  const [page, setPage] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ready | failed

  useEffect(() => {
    let cancelled = false;
    getPageBySlug(SLUG).then((data) => {
      if (cancelled) return;
      if (data.success) setPage(data.page);
      setStatus(data.success ? "ready" : "failed");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (status !== "ready") {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 min-h-[60vh]">
        {status === "loading" ? (
          <p className="text-slate-600">{t("Loading...", "लोड हो रहा है...")}</p>
        ) : (
          <>
            <h1 className="text-xl font-semibold mb-4">
              {t("Something went wrong loading this page", "इस पेज को लोड करने में समस्या हुई")}
            </h1>
            <button type="button" onClick={() => window.location.reload()} className="acc-cta-btn rounded-lg px-4 py-2 text-sm">
              {t("Try again", "फिर से कोशिश करें")}
            </button>
          </>
        )}
      </div>
    );
  }

  const showHindi = language === "hi" && page.titleHi && page.contentHi;
  const title = showHindi ? page.titleHi : page.title;
  const content = showHindi ? page.contentHi : page.content;

  return (
    <article className="max-w-3xl mx-auto px-4 sm:px-6 py-10 md:py-14" lang={showHindi ? "hi" : "en"}>
      <Seo title={title} description={truncateAtWordBoundary(content)} url={`${SITE_URL}${SITE_PRIVACY_POLICY_PATH}`} />
      <h1 className="text-3xl md:text-4xl font-bold mb-6">{title}</h1>
      <div className="acc-policy">
        {content.split("\n\n").map((block, index) => (isHeading(block) ? <h2 key={index}>{block}</h2> : <p key={index}>{block}</p>))}
      </div>
    </article>
  );
}

export default AcPrivacyPolicy;

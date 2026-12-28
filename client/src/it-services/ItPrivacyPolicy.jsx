import { useEffect, useState } from "react";

import Seo from "../components/Seo";
import { IT_PRIVACY_POLICY_PATH } from "../config/itPaths";
import { useLanguage } from "../context/LanguageContext";
import { getPageBySlug } from "../services/pageService";
import { SITE_URL } from "../utils/siteUrl";
import { truncateAtWordBoundary } from "../utils/truncateMetaDescription";

const SLUG = IT_PRIVACY_POLICY_PATH.split("/").pop();

// The approved text is shown exactly as stored in the CMS; only the presentation depends on the block:
// "3. Information we collect" is a section heading, "• ..." is a list line, anything else a paragraph.
const HEADING_RE = /^\d+\. [^\n]+$/;

// IT Services privacy policy inside the IT layout. Same URL, CMS record, title, description and canonical
// as the generic pages/PolicyPage.jsx, which still serves every other /policies/:slug page. Like there,
// the language toggle switches the text; the policy has no separate /hi URL.
function ItPrivacyPolicy() {
  const { t, language } = useLanguage();
  const [page, setPage] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ready | not-found | load-failed

  useEffect(() => {
    let cancelled = false;
    getPageBySlug(SLUG).then((data) => {
      if (cancelled) return;
      if (data.success) {
        setPage(data.page);
        setStatus("ready");
      } else {
        // Only a confirmed 404 is "not found" (noindex); a failed request offers a retry.
        setStatus(data.notFound ? "not-found" : "load-failed");
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (status !== "ready") {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 min-h-[60vh]">
        {status === "loading" && <p className="text-slate-600">{t("Loading...", "लोड हो रहा है...")}</p>}
        {status === "not-found" && (
          <>
            <Seo title="Page Not Found" noindex />
            <h1 className="text-2xl font-bold">{t("Page not found", "पेज नहीं मिला")}</h1>
          </>
        )}
        {status === "load-failed" && (
          <>
            <h1 className="text-xl font-semibold mb-4">
              {t("Something went wrong loading this page", "इस पेज को लोड करने में समस्या हुई")}
            </h1>
            <button type="button" onClick={() => window.location.reload()} className="it-link-cta">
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
      <Seo title={title} description={truncateAtWordBoundary(content)} url={`${SITE_URL}${IT_PRIVACY_POLICY_PATH}`} />
      <h1 className="text-3xl md:text-4xl font-bold mb-6">{title}</h1>
      <div className="it-policy">
        {content.split("\n\n").map((block, index) => {
          if (HEADING_RE.test(block)) return <h2 key={index}>{block}</h2>;
          return <p key={index} className={block.startsWith("• ") ? "it-policy-item" : undefined}>{block}</p>;
        })}
      </div>
    </article>
  );
}

export default ItPrivacyPolicy;

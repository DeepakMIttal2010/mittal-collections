import Seo from "../components/Seo";
import { NOTICE, NOTICE_TITLE, wordingIsFinal } from "../config/customerFeedback";
import { useLanguage } from "../context/LanguageContext";
import { REVIEW_NOTICE_PATH } from "../utils/languageFromPath";
import { SITE_URL } from "../utils/siteUrl";

// Linked from the feedback form. Kept in code, not in Admin > Pages, so its
// text always belongs to the version stored with each review. Like the other
// policies it has one address, and the language button switches the text.
function ReviewPrivacyNotice() {
  const { language, t } = useLanguage();
  const lang = language === "hi" ? "hi" : "en";
  const notice = NOTICE[lang];

  return (
    <div className="max-w-3xl mx-auto px-4 py-12 md:py-16">
      <Seo title={NOTICE_TITLE[lang]} url={`${SITE_URL}${REVIEW_NOTICE_PATH}`} noindex />
      <h1 className="text-3xl font-bold text-slate-900 mb-6">{NOTICE_TITLE[lang]}</h1>
      {wordingIsFinal() ? (
        <div className="space-y-6 text-slate-600 leading-relaxed break-words">
          <p>{notice.intro}</p>
          {notice.sections.map((s) => (
            <section key={s.title}>
              <h2 className="text-lg font-semibold text-slate-900 mb-2">{s.title}</h2>
              {s.text && <p>{s.text}</p>}
              {s.points && (
                <ul className="list-disc pl-5 space-y-1">
                  {s.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      ) : (
        <p className="text-slate-600">
          {t("This notice will be available when our feedback form opens.", "यह सूचना हमारा फ़ीडबैक फ़ॉर्म शुरू होने पर उपलब्ध होगी।")}
        </p>
      )}
    </div>
  );
}

export default ReviewPrivacyNotice;

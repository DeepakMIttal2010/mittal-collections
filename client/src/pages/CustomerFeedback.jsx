import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FaStar } from "react-icons/fa";

import PageLoader from "../components/PageLoader";
import Seo from "../components/Seo";
import {
  FEEDBACK_ABOUT,
  FEEDBACK_CONSENT,
  FEEDBACK_INTRO,
  FEEDBACK_MAX,
  FEEDBACK_PUBLISH_CONSENT,
  NOTICE_TITLE,
  buildFeedback,
  findProblems,
  wordingIsFinal,
} from "../config/customerFeedback";
import { useLanguage } from "../context/LanguageContext";
import { getFeedbackStatus, sendFeedback } from "../services/customerFeedbackService";
import { getSiteSettings } from "../services/settingsService";
import { isHindiPath } from "../utils/hindiPath";
import { REVIEW_NOTICE_PATH } from "../utils/languageFromPath";
import { newRequestId } from "../utils/requestId";
import { SITE_URL } from "../utils/siteUrl";
import { toWhatsAppNumber } from "../utils/whatsapp";

const EMPTY = { about: "", rating: 0, content: "", name: "", location: "", mobile: "", agree: false, publish: false };
const inputClass =
  "w-full bg-slate-100 rounded-lg px-4 py-3 outline-none text-base text-slate-800 focus:ring-2 focus:ring-blue-900/40";

const PROBLEM_TEXT = {
  about: ["Please choose one", "कृपया एक चुनें"],
  rating: ["Please choose 1 to 5 stars", "कृपया 1 से 5 स्टार चुनें"],
  content: ["Please write your feedback", "कृपया अपना फ़ीडबैक लिखें"],
  location: ["Please write only your city, without numbers", "कृपया केवल अपना शहर लिखें, बिना अंकों के"],
  mobile: ["Enter a valid 10-digit mobile number, or leave this empty", "सही 10 अंकों का मोबाइल नंबर लिखें, या इसे खाली छोड़ दें"],
  agree: ["Please tick this box to send your feedback", "फ़ीडबैक भेजने के लिए इस बॉक्स पर टिक करें"],
};

// By HTTP status; anything else gets the last one.
const SEND_ERROR = {
  409: [
    "Our privacy wording has changed. Please copy your text, reload this page and send it again.",
    "हमारी गोपनीयता की जानकारी बदल गई है। कृपया अपना लिखा हुआ कॉपी करें, पेज दोबारा खोलें और फिर भेजें।",
  ],
  429: [
    "Too many messages from this network right now. Please try again later.",
    "इस नेटवर्क से अभी बहुत ज़्यादा संदेश आ चुके हैं। कृपया थोड़ी देर बाद कोशिश करें।",
  ],
  other: [
    "Your feedback was not sent. What you wrote is still here; please try again.",
    "आपका फ़ीडबैक नहीं भेजा जा सका। आपका लिखा हुआ यहीं है; कृपया फिर कोशिश करें।",
  ],
};

function WhatsAppLink({ phone, children }) {
  if (!phone) return null;
  return (
    <a
      href={`https://wa.me/${toWhatsAppNumber(phone)}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block mt-5 bg-green-700 hover:bg-green-800 text-white font-semibold rounded-full px-6 py-3"
    >
      {children}
    </a>
  );
}

function FeedbackForm({ tx, lang, onSent, onClosed }) {
  const [values, setValues] = useState(EMPTY);
  const [problems, setProblems] = useState([]);
  const [sendError, setSendError] = useState(null);
  const [sending, setSending] = useState(false);
  const [website, setWebsite] = useState("");
  const [requestId] = useState(newRequestId);

  const set = (key, value) => {
    setValues((v) => ({ ...v, [key]: value }));
    setProblems((p) => p.filter((k) => k !== key));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (sending) return;
    setSendError(null);
    const found = findProblems(values);
    setProblems(found);
    if (found.length) {
      document.getElementById(`fb-${found[0]}`)?.focus();
      return;
    }
    setSending(true);
    const result = await sendFeedback(buildFeedback(values, { requestId, language: lang, website }));
    setSending(false);
    if (result.success) onSent(result.reviewNo);
    else if (result.status === 503) onClosed();
    else setSendError(SEND_ERROR[result.status] || SEND_ERROR.other);
  };

  const problem = (key) =>
    problems.includes(key) ? (
      <p id={`fb-${key}-error`} role="alert" className="text-sm text-red-700 mt-1">
        {tx(...PROBLEM_TEXT[key])}
      </p>
    ) : null;
  const describe = (key) => ({
    "aria-invalid": problems.includes(key) || undefined,
    "aria-describedby": problems.includes(key) ? `fb-${key}-error` : undefined,
  });
  const optional = <span className="font-normal text-slate-500">({tx("optional", "वैकल्पिक")})</span>;
  const label = "block font-semibold text-slate-800 mb-2";

  return (
    <form onSubmit={submit} noValidate className="space-y-7" aria-label={tx("Customer feedback", "ग्राहक फ़ीडबैक")}>
      {/* People never see this field; only spam programs fill it. */}
      <div aria-hidden="true" className="absolute -left-[10000px] w-px h-px overflow-hidden">
        <label htmlFor="fb-website">Website</label>
        <input id="fb-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <fieldset {...describe("about")}>
        <legend className={label}>{tx("What is your feedback about?", "आपका फ़ीडबैक किस बारे में है?")}</legend>
        <div className="grid sm:grid-cols-2 gap-2">
          {FEEDBACK_ABOUT.map((a, i) => (
            <label key={a.key} className="flex items-center gap-3 border border-slate-300 rounded-lg px-4 py-3 cursor-pointer has-checked:border-blue-900 has-checked:bg-blue-50">
              <input
                id={i === 0 ? "fb-about" : undefined}
                type="radio"
                name="about"
                className="h-4 w-4"
                checked={values.about === a.key}
                onChange={() => set("about", a.key)}
              />
              {tx(a.en, a.hi)}
            </label>
          ))}
        </div>
        {problem("about")}
      </fieldset>

      <fieldset {...describe("rating")}>
        <legend className={label}>{tx("How was your experience?", "आपका अनुभव कैसा रहा?")}</legend>
        <div className="flex">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer p-1.5 rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-blue-900">
              <input
                id={n === 1 ? "fb-rating" : undefined}
                type="radio"
                name="rating"
                className="sr-only"
                checked={values.rating === n}
                onChange={() => set("rating", n)}
              />
              <span className="sr-only">{tx(n === 1 ? "1 star" : `${n} stars`, `${n} स्टार`)}</span>
              <FaStar aria-hidden="true" className={`text-4xl ${n <= values.rating ? "text-amber-500" : "text-slate-300"}`} />
            </label>
          ))}
        </div>
        {problem("rating")}
      </fieldset>

      <div>
        <label htmlFor="fb-content" className={label}>{tx("Your feedback", "अपना फ़ीडबैक लिखें")}</label>
        <textarea
          id="fb-content"
          rows={4}
          maxLength={FEEDBACK_MAX.content}
          className={inputClass}
          value={values.content}
          onChange={(e) => set("content", e.target.value)}
          {...describe("content")}
        />
        {problem("content")}
      </div>

      <div className="grid sm:grid-cols-2 gap-5">
        <div>
          <label htmlFor="fb-name" className={label}>{tx("Name", "नाम")} {optional}</label>
          <input id="fb-name" autoComplete="name" maxLength={FEEDBACK_MAX.name} className={inputClass} value={values.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div>
          <label htmlFor="fb-location" className={label}>{tx("City", "शहर")} {optional}</label>
          <input
            id="fb-location"
            autoComplete="address-level2"
            maxLength={FEEDBACK_MAX.location}
            className={inputClass}
            value={values.location}
            onChange={(e) => set("location", e.target.value)}
            {...describe("location")}
          />
          {problem("location") || (
            <p className="text-sm text-slate-500 mt-1">{tx("Only your city, not your address", "केवल अपना शहर, पता नहीं")}</p>
          )}
        </div>
        <div>
          <label htmlFor="fb-mobile" className={label}>{tx("Mobile number", "मोबाइल नंबर")} {optional}</label>
          <input
            id="fb-mobile"
            type="tel"
            autoComplete="tel"
            maxLength={FEEDBACK_MAX.mobile}
            className={inputClass}
            value={values.mobile}
            onChange={(e) => set("mobile", e.target.value)}
            {...describe("mobile")}
          />
          {problem("mobile") || (
            <p className="text-sm text-slate-500 mt-1">{tx("Only if you would like a reply", "केवल अगर आप जवाब चाहते हैं")}</p>
          )}
        </div>
      </div>

      <div>
        <div className="flex items-start gap-3 text-sm text-slate-700">
          <input id="fb-agree" type="checkbox" className="mt-0.5 h-5 w-5 flex-none" checked={values.agree} onChange={(e) => set("agree", e.target.checked)} {...describe("agree")} />
          <div>
            <label htmlFor="fb-agree">{FEEDBACK_CONSENT[lang]}</label>{" "}
            {/* A new tab, so nothing typed here is lost. */}
            <Link to={REVIEW_NOTICE_PATH} target="_blank" className="underline text-blue-900">
              {tx(NOTICE_TITLE.en, NOTICE_TITLE.hi)}
            </Link>
          </div>
        </div>
        {problem("agree")}
        {/* Never ticked in advance; the form can be sent without it. */}
        <div className="flex items-start gap-3 text-sm text-slate-700 mt-4">
          <input id="fb-publish" type="checkbox" className="mt-0.5 h-5 w-5 flex-none" checked={values.publish} onChange={(e) => set("publish", e.target.checked)} />
          <label htmlFor="fb-publish">{FEEDBACK_PUBLISH_CONSENT[lang]}</label>
        </div>
      </div>

      {sendError && (
        <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-3">{tx(...sendError)}</p>
      )}

      <button type="submit" disabled={sending} className="w-full sm:w-auto bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-8 py-3.5 disabled:opacity-60">
        {sending ? tx("Sending…", "भेज रहे हैं…") : tx("Send feedback", "फ़ीडबैक भेजें")}
      </button>
    </form>
  );
}

// A short feedback form anyone can open from a link, without an account. What
// is sent goes to Admin > Customer Reviews and is never published by itself.
function CustomerFeedback() {
  const { language, setLanguage } = useLanguage();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const isHindi = isHindiPath(pathname);
  const lang = isHindi ? "hi" : "en";
  const tx = (en, hi) => (isHindi ? hi : en);

  const [status, setStatus] = useState("loading"); // loading | open | closed | error
  const [reviewNo, setReviewNo] = useState("");
  const [phone, setPhone] = useState("");
  const thanksRef = useRef(null);

  // The address decides the language on arrival; after that the language
  // button moves to the other address (same as NewArrivalsPage.jsx).
  const syncedRef = useRef(false);
  useEffect(() => {
    if (!syncedRef.current) {
      syncedRef.current = true;
      if ((language === "hi") !== isHindi) setLanguage(isHindi ? "hi" : "en");
      return;
    }
    const wantHindi = language === "hi";
    if (wantHindi !== isHindi) navigate(`${wantHindi ? "/hi/review" : "/review"}${search}`, { replace: true });
  }, [language, isHindi, setLanguage, navigate, search]);

  const load = useCallback(async () => {
    // Draft wording is never shown, even if the server were switched on.
    setStatus(wordingIsFinal() ? await getFeedbackStatus() : "closed");
  }, []);

  useEffect(() => {
    load();
    // Without a phone number the WhatsApp button simply stays hidden.
    getSiteSettings()
      .then((d) => setPhone(d.settings?.phone || ""))
      .catch(() => setPhone(""));
  }, [load]);

  useEffect(() => {
    if (reviewNo) thanksRef.current?.focus();
  }, [reviewNo]);

  const whatsApp = <WhatsAppLink phone={phone}>{tx("Message us on WhatsApp", "WhatsApp पर संदेश भेजें")}</WhatsAppLink>;

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 md:py-14 min-h-[60vh]">
      <Seo
        title={tx("Share your feedback", "अपना फ़ीडबैक दें")}
        description={tx("Tell Mittal Collections about your experience. No account needed.", "Mittal Collections को अपना अनुभव बताएं। अकाउंट की ज़रूरत नहीं।")}
        url={`${SITE_URL}${isHindi ? "/hi" : ""}/review`}
        lang={lang}
        noindex
      />
      <h1 className="text-3xl font-bold text-slate-900 mb-2">{tx("Share your feedback", "अपना फ़ीडबैक दें")}</h1>

      {status === "loading" && <PageLoader />}

      {status === "closed" && (
        <div role="status">
          <p className="text-slate-600">
            {tx("Our feedback form has not started yet. You can tell us on WhatsApp.", "हमारा फ़ीडबैक फ़ॉर्म अभी शुरू नहीं हुआ है। आप हमें WhatsApp पर बता सकते हैं।")}
          </p>
          {whatsApp}
        </div>
      )}

      {status === "error" && (
        <div role="alert">
          <p className="text-slate-600">{tx("This page could not load.", "यह पेज लोड नहीं हो सका।")}</p>
          <button
            type="button"
            onClick={() => {
              setStatus("loading");
              load();
            }}
            className="mt-3 text-blue-900 underline"
          >
            {tx("Try again", "फिर से कोशिश करें")}
          </button>
          <div>{whatsApp}</div>
        </div>
      )}

      {status === "open" &&
        (reviewNo ? (
          <div ref={thanksRef} tabIndex={-1} role="status" className="mt-6 rounded-2xl border border-green-200 bg-green-50 p-6 outline-none">
            <h2 className="text-xl font-semibold text-green-900 mb-2">{tx("Thank you! We have received your feedback.", "धन्यवाद! हमें आपका फ़ीडबैक मिल गया है।")}</h2>
            <p className="text-slate-700">
              {tx("Your feedback number:", "आपका फ़ीडबैक नंबर:")} <strong className="font-mono">{reviewNo}</strong>
            </p>
            <p className="text-sm text-slate-600 mt-2">
              {tx("Please save it in case you want us to remove your feedback later.", "इसे संभालकर रखें, ताकि बाद में फ़ीडबैक हटवाना हो तो काम आए।")}
            </p>
          </div>
        ) : (
          <>
            <p className="text-slate-600 mb-8">{FEEDBACK_INTRO[lang]}</p>
            <FeedbackForm tx={tx} lang={lang} onSent={setReviewNo} onClosed={() => setStatus("closed")} />
          </>
        ))}
    </div>
  );
}

export default CustomerFeedback;

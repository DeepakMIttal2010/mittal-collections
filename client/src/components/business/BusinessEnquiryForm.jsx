import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { submitBusinessEnquiry } from "../../services/businessEnquiryService";
import { getSiteSettings } from "../../services/settingsService";
import { toWhatsAppNumber } from "../../utils/whatsapp";
import { useLanguage } from "../../context/LanguageContext";
import {
  BUSINESS_CATEGORIES,
  SELLER_BUSINESS_TYPES,
  INDIAN_STATES,
  ENQUIRY_TYPES,
} from "../../config/businessConfig";

const newRequestId = () => {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

const EMPTY = {
  name: "",
  mobile: "",
  businessName: "",
  email: "",
  city: "",
  state: "",
  businessCategory: "",
  businessCategoryOther: "",
  description: "",
  message: "",
  consent: false,
  hasWebsite: "",
  hasDomain: "",
  approxProducts: "",
  requirements: "",
  productCategory: "",
  businessType: "",
};

const inputClass =
  "w-full bg-slate-100 rounded-lg px-4 py-3 outline-none text-sm text-slate-800 placeholder:text-slate-500 focus:ring-2 focus:ring-blue-900/30";

// Mirrors the server rules for fast feedback; the server re-validates all of it.
const validate = (v, type, t) => {
  const e = {};
  if (!v.name.trim()) e.name = t("Please enter your name", "कृपया अपना नाम लिखें");
  const digits = v.mobile.replace(/[\s-]/g, "").replace(/^\+91/, "").replace(/^0(?=\d{10}$)/, "");
  if (!/^[6-9]\d{9}$/.test(digits)) e.mobile = t("Enter a valid 10-digit mobile number", "सही 10 अंकों का मोबाइल नंबर लिखें");
  if (!v.businessName.trim()) e.businessName = t("Please enter your business name", "कृपया बिज़नेस का नाम लिखें");
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) {
    e.email = t("Enter a valid email address", "सही ईमेल पता लिखें");
  }
  if (!v.city.trim()) e.city = t("Please enter your city", "कृपया शहर लिखें");
  if (!v.state) e.state = t("Please choose your state", "कृपया राज्य चुनें");
  if (!v.businessCategory) e.businessCategory = t("Please choose a category", "कृपया श्रेणी चुनें");
  if (!v.description.trim()) e.description = t("Please tell us a little about your business", "कृपया अपने बिज़नेस के बारे में थोड़ा बताएं");
  if (!v.consent) e.consent = t("Please accept the privacy notice to continue", "आगे बढ़ने के लिए गोपनीयता सूचना स्वीकार करें");
  if (!type) e.enquiryType = t("Please choose what you need", "कृपया चुनें कि आपको क्या चाहिए");
  return e;
};

function Field({ id, label, error, optional, children, hint }) {
  const { t } = useLanguage();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1.5">
        {label}
        {optional && <span className="text-slate-400 font-normal"> ({t("optional", "वैकल्पिक")})</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-red-600 mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

// One reusable enquiry form. `lockedType` pins the enquiry type (service
// pages); leave it undefined on the generic contact page to show a chooser.
function BusinessEnquiryForm({ lockedType }) {
  const { t, language } = useLanguage();
  const [type, setType] = useState(lockedType || "");
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [startedAt] = useState(() => Date.now());
  const [requestId] = useState(newRequestId);

  useEffect(() => {
    if (lockedType) setType(lockedType);
  }, [lockedType]);

  useEffect(() => {
    getSiteSettings().then((d) => d.success && setPhone(d.settings?.phone || ""));
  }, []);

  const set = (name) => (e) => {
    const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setValues((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const categories = useMemo(() => BUSINESS_CATEGORIES, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setServerError("");

    const found = validate(values, type, t);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = Object.keys(found)[0];
      document.getElementById(`bq-${first}`)?.focus();
      return;
    }

    const details =
      type === ENQUIRY_TYPES.WEBSITE
        ? {
            hasWebsite: values.hasWebsite,
            hasDomain: values.hasDomain,
            approxProducts: values.approxProducts,
            requirements: values.requirements,
          }
        : {
            productCategory: values.productCategory,
            approxProducts: values.approxProducts,
            businessType: values.businessType,
          };

    setSubmitting(true);
    const result = await submitBusinessEnquiry({
      requestId,
      startedAt,
      website: honeypot,
      enquiryType: type,
      name: values.name,
      mobile: values.mobile,
      businessName: values.businessName,
      email: values.email,
      city: values.city,
      state: values.state,
      businessCategory: values.businessCategory,
      businessCategoryOther: values.businessCategory === "Other" ? values.businessCategoryOther : "",
      description: values.description,
      message: values.message,
      details,
      consent: values.consent,
      lang: language,
    });
    setSubmitting(false);

    if (result.success) {
      setReference(result.referenceNo);
      return;
    }
    if (result.status === 429) {
      setServerError(
        t(
          "Too many enquiries from this network right now. Please try again later or message us on WhatsApp.",
          "इस नेटवर्क से अभी बहुत ज़्यादा पूछताछ आ चुकी हैं। कृपया बाद में कोशिश करें या WhatsApp पर संदेश भेजें।",
        ),
      );
    } else {
      setServerError(
        result.message ||
          t("Something went wrong. Please try again.", "कुछ गड़बड़ हो गई। कृपया फिर कोशिश करें।"),
      );
    }
  };

  if (reference) {
    const waText = encodeURIComponent(
      t(
        `Hi, I submitted a business enquiry. Reference: ${reference}`,
        `नमस्ते, मैंने बिज़नेस पूछताछ भेजी है। रेफरेंस: ${reference}`,
      ),
    );
    return (
      <div role="status" className="rounded-2xl border border-green-200 bg-green-50 p-6">
        <h3 className="text-xl font-semibold text-green-900 mb-2">
          {t("Thank you! We have received your enquiry.", "धन्यवाद! हमें आपकी पूछताछ मिल गई है।")}
        </h3>
        <p className="text-slate-700 mb-3">
          {t("Your reference number:", "आपका रेफरेंस नंबर:")}{" "}
          <strong className="font-mono">{reference}</strong>
        </p>
        <p className="text-slate-600 text-sm mb-4">
          {type === ENQUIRY_TYPES.SELLER
            ? t(
                "Our marketplace is not open yet. We have noted your interest and will contact you when seller onboarding begins.",
                "हमारा मार्केटप्लेस अभी शुरू नहीं हुआ है। हमने आपकी रुचि दर्ज कर ली है और सेलर ऑनबोर्डिंग शुरू होने पर आपसे संपर्क करेंगे।",
              )
            : t(
                "Our team will review your requirements and get in touch with you.",
                "हमारी टीम आपकी ज़रूरतें देखकर आपसे संपर्क करेगी।",
              )}
        </p>
        {phone && (
          <a
            href={`https://wa.me/${toWhatsAppNumber(phone)}?text=${waText}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block bg-[#25D366] hover:bg-[#1ebe5a] text-white font-semibold rounded-full px-6 py-3 transition-colors"
          >
            {t("Chat with us on WhatsApp", "WhatsApp पर बात करें")}
          </a>
        )}
      </div>
    );
  }

  const err = (n) => errors[n];
  const aria = (n) => ({
    id: `bq-${n}`,
    "aria-invalid": err(n) ? "true" : undefined,
    "aria-describedby": err(n) ? `bq-${n}-error` : undefined,
  });

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5" aria-label={t("Business enquiry form", "बिज़नेस पूछताछ फ़ॉर्म")}>
      {/* Honeypot: invisible to people, tempting to bots. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label htmlFor="bq-website">Website</label>
        <input id="bq-website" type="text" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
      </div>

      {!lockedType && (
        <Field id="bq-enquiryType" label={t("What do you need?", "आपको क्या चाहिए?")} error={err("enquiryType")}>
          <select id="bq-enquiryType" className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">{t("Select…", "चुनें…")}</option>
            <option value={ENQUIRY_TYPES.WEBSITE}>{t("I want my own E-Commerce Website", "मुझे अपनी ई-कॉमर्स वेबसाइट चाहिए")}</option>
            <option value={ENQUIRY_TYPES.SELLER}>{t("I want to sell products on Mittal Collections", "मैं Mittal Collections पर अपने प्रोडक्ट बेचना चाहता/चाहती हूँ")}</option>
          </select>
        </Field>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <Field id="bq-name" label={t("Full name", "पूरा नाम")} error={err("name")}>
          <input {...aria("name")} className={inputClass} value={values.name} onChange={set("name")} autoComplete="name" maxLength={100} />
        </Field>
        <Field id="bq-mobile" label={t("Mobile number", "मोबाइल नंबर")} error={err("mobile")}>
          <input {...aria("mobile")} className={inputClass} value={values.mobile} onChange={set("mobile")} inputMode="tel" autoComplete="tel" maxLength={16} placeholder="98XXXXXXXX" />
        </Field>
        <Field id="bq-businessName" label={t("Business name", "बिज़नेस का नाम")} error={err("businessName")}>
          <input {...aria("businessName")} className={inputClass} value={values.businessName} onChange={set("businessName")} autoComplete="organization" maxLength={150} />
        </Field>
        <Field id="bq-email" label={t("Email address", "ईमेल पता")} error={err("email")} optional>
          <input {...aria("email")} type="email" className={inputClass} value={values.email} onChange={set("email")} autoComplete="email" maxLength={254} />
        </Field>
        <Field id="bq-city" label={t("City", "शहर")} error={err("city")}>
          <input {...aria("city")} className={inputClass} value={values.city} onChange={set("city")} autoComplete="address-level2" maxLength={80} />
        </Field>
        <Field id="bq-state" label={t("State", "राज्य")} error={err("state")}>
          <select {...aria("state")} className={inputClass} value={values.state} onChange={set("state")}>
            <option value="">{t("Select state", "राज्य चुनें")}</option>
            {INDIAN_STATES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </Field>
      </div>

      <Field id="bq-businessCategory" label={t("Business category", "बिज़नेस श्रेणी")} error={err("businessCategory")}>
        <select {...aria("businessCategory")} className={inputClass} value={values.businessCategory} onChange={set("businessCategory")}>
          <option value="">{t("Select category", "श्रेणी चुनें")}</option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>{t(c.value, c.hi)}</option>
          ))}
        </select>
      </Field>
      {values.businessCategory === "Other" && (
        <Field id="bq-businessCategoryOther" label={t("Please specify", "कृपया बताएं")} optional>
          <input id="bq-businessCategoryOther" className={inputClass} value={values.businessCategoryOther} onChange={set("businessCategoryOther")} maxLength={100} />
        </Field>
      )}

      <Field id="bq-description" label={t("Tell us about your business", "अपने बिज़नेस के बारे में बताएं")} error={err("description")}>
        <textarea {...aria("description")} rows={3} className={`${inputClass} resize-none`} value={values.description} onChange={set("description")} maxLength={1000} />
      </Field>

      {type === ENQUIRY_TYPES.WEBSITE && (
        <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-5 border border-slate-200 rounded-xl p-4">
          <legend className="px-2 text-sm font-semibold text-slate-700">{t("About your website (optional)", "आपकी वेबसाइट के बारे में (वैकल्पिक)")}</legend>
          <Field id="bq-hasWebsite" label={t("Do you already have a website?", "क्या आपकी पहले से वेबसाइट है?")}>
            <select id="bq-hasWebsite" className={inputClass} value={values.hasWebsite} onChange={set("hasWebsite")}>
              <option value="">—</option>
              <option value="yes">{t("Yes", "हाँ")}</option>
              <option value="no">{t("No", "नहीं")}</option>
            </select>
          </Field>
          <Field id="bq-hasDomain" label={t("Do you have a domain name?", "क्या आपके पास डोमेन नाम है?")}>
            <select id="bq-hasDomain" className={inputClass} value={values.hasDomain} onChange={set("hasDomain")}>
              <option value="">—</option>
              <option value="yes">{t("Yes", "हाँ")}</option>
              <option value="no">{t("No", "नहीं")}</option>
            </select>
          </Field>
          <Field id="bq-approxProducts" label={t("Approximate number of products", "प्रोडक्ट की लगभग संख्या")}>
            <input id="bq-approxProducts" className={inputClass} value={values.approxProducts} onChange={set("approxProducts")} maxLength={50} />
          </Field>
          <Field id="bq-requirements" label={t("Any special requirements?", "कोई ख़ास ज़रूरत?")}>
            <input id="bq-requirements" className={inputClass} value={values.requirements} onChange={set("requirements")} maxLength={500} />
          </Field>
        </fieldset>
      )}

      {type === ENQUIRY_TYPES.SELLER && (
        <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-5 border border-slate-200 rounded-xl p-4">
          <legend className="px-2 text-sm font-semibold text-slate-700">{t("About your products (optional)", "आपके प्रोडक्ट के बारे में (वैकल्पिक)")}</legend>
          <Field id="bq-productCategory" label={t("Product category", "प्रोडक्ट श्रेणी")}>
            <input id="bq-productCategory" className={inputClass} value={values.productCategory} onChange={set("productCategory")} maxLength={100} />
          </Field>
          <Field id="bq-approxProducts" label={t("Approximate number of products", "प्रोडक्ट की लगभग संख्या")}>
            <input id="bq-approxProducts" className={inputClass} value={values.approxProducts} onChange={set("approxProducts")} maxLength={50} />
          </Field>
          <Field id="bq-businessType" label={t("Business type", "बिज़नेस का प्रकार")}>
            <select id="bq-businessType" className={inputClass} value={values.businessType} onChange={set("businessType")}>
              <option value="">—</option>
              {SELLER_BUSINESS_TYPES.map((b) => (
                <option key={b.value} value={b.value}>{t(b.value, b.hi)}</option>
              ))}
            </select>
          </Field>
        </fieldset>
      )}

      <Field id="bq-message" label={t("Additional message", "अतिरिक्त संदेश")} optional>
        <textarea id="bq-message" rows={2} className={`${inputClass} resize-none`} value={values.message} onChange={set("message")} maxLength={1000} />
      </Field>

      <div>
        <label className="flex items-start gap-3 text-sm text-slate-700">
          <input {...aria("consent")} type="checkbox" className="mt-1 h-4 w-4" checked={values.consent} onChange={set("consent")} />
          <span>
            {t(
              "I agree that Mittal Collections may store my details to respond to this enquiry. See our ",
              "मैं सहमत हूँ कि Mittal Collections इस पूछताछ का जवाब देने के लिए मेरी जानकारी रख सकता है। हमारी ",
            )}
            <Link to="/policies/privacy-policy" target="_blank" className="underline text-blue-900">
              {t("Privacy Policy", "गोपनीयता नीति")}
            </Link>
            {t(".", " देखें।")}
          </span>
        </label>
        {err("consent") && (
          <p id="bq-consent-error" role="alert" className="text-xs text-red-600 mt-1">{err("consent")}</p>
        )}
      </div>

      {serverError && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {serverError}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-8 py-3.5 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {submitting
          ? t("Sending…", "भेज रहे हैं…")
          : type === ENQUIRY_TYPES.SELLER
            ? t("Submit Interest", "रुचि दर्ज करें")
            : t("Get a Quote", "कोटेशन पाएं")}
      </button>
    </form>
  );
}

export default BusinessEnquiryForm;

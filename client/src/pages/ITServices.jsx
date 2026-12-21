import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FaWhatsapp, FaCheckCircle } from "react-icons/fa";

import Seo from "../components/Seo";
import { useLanguage } from "../context/LanguageContext";
import { isHindiPath } from "../utils/hindiPath";
import { SITE_URL } from "../utils/siteUrl";
import { submitContactMessage } from "../services/contactService";
import {
  IT_SERVICES, IT_TITLE, IT_DESCRIPTION, IT_STEPS, IT_WHY, IT_PROJECTS, IT_FAQS, IT_COUNTRIES, IT_WHATSAPP_NOTE, IT_PRIVACY_NOTE, IT_PRIVACY_LINK_LABEL, IT_PRIVACY_POLICY_PATH, isValidPhone, isCountryValid,
  IT_HERO, IT_HEADINGS, buildEnquiryPayload, buildItWhatsAppUrl, buildItJsonLd, newRequestId,
} from "../config/itServices";

const EMPTY = { name: "", businessName: "", mobile: "", country: "", otherCountry: "", email: "", service: "", budget: "", details: "", website: "" };

const inputClass =
  "w-full bg-white border border-slate-300 rounded-lg px-4 py-3 text-sm text-slate-800 placeholder:text-slate-500 focus:outline-2 focus:outline-[var(--it-teal)]";

// /it-services and /hi/it-services are one component in two languages; the
// URL decides the language and the header toggle navigates between them.
function ITServices() {
  const { t, language, setLanguage } = useLanguage();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const isHindi = isHindiPath(pathname);
  const lang = isHindi ? "hi" : "en";
  const pick = (en, hi) => (isHindi ? hi : en);

  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState("idle"); // idle | sending | sent | failed
  // One id per enquiry attempt: a retry after a failure keeps it (so it is never saved twice),
  // a new enquiry after a success gets a fresh one.
  const requestIdRef = useRef(newRequestId());

  // The URL decides the language on first load; after that the header's
  // language toggle moves to the other URL (same as NewArrivalsPage.jsx).
  const hasSyncedRef = useRef(false);
  useEffect(() => {
    if (!hasSyncedRef.current) {
      hasSyncedRef.current = true;
      if ((language === "hi") !== isHindi) setLanguage(isHindi ? "hi" : "en");
      return;
    }
    if ((language === "hi") === isHindi) return;
    navigate(language === "hi" ? "/hi/it-services" : "/it-services", { replace: true });
  }, [language, isHindi, setLanguage, navigate]);

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    if (form.website) return; // honeypot: real visitors never see this field
    if (!isCountryValid(form.country, form.otherCountry)) {
      setStatus("badcountry");
      return;
    }
    if (!isValidPhone(form.mobile)) {
      setStatus("badphone");
      return;
    }
    setStatus("sending");
    const res = await submitContactMessage(buildEnquiryPayload(form, requestIdRef.current));
    if (res?.success) {
      setStatus("sent");
      setForm(EMPTY);
      requestIdRef.current = newRequestId();
    } else {
      setStatus("failed");
    }
  };

  const waUrl = buildItWhatsAppUrl();
  const url = `${SITE_URL}${isHindi ? "/hi" : ""}/it-services`;

  const jsonLd = buildItJsonLd(isHindi, url, SITE_URL);

  const whatsappCta = (
    <div className="flex flex-col items-center sm:items-start gap-1">
      <a
        href={waUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold px-6 py-3"
      >
        <FaWhatsapp aria-hidden="true" /> {t("Chat on WhatsApp", "WhatsApp पर बात करें")}
      </a>
      <span className="text-xs opacity-80">{pick(IT_WHATSAPP_NOTE.en, IT_WHATSAPP_NOTE.hi)}</span>
    </div>
  );

  return (
    <div className="text-[var(--it-ink)]">
      <Seo
        title={IT_TITLE[lang]}
        description={IT_DESCRIPTION[lang]}
        url={url}
        lang={lang}
        alternateLangs={[
          { lang: "en", url: `${SITE_URL}/it-services` },
          { lang: "hi", url: `${SITE_URL}/hi/it-services` },
          { lang: "x-default", url: `${SITE_URL}/it-services` },
        ]}
        jsonLd={jsonLd}
      />

      {/* Hero: text only, no image, so LCP is the heading and nothing shifts. */}
      <section className="bg-[var(--it-navy)] text-white">
        <div className="max-w-5xl mx-auto px-4 py-16 md:py-24">
          <p className="text-teal-300 font-semibold mb-3">{IT_HERO.eyebrow}</p>
          <h1 className="text-3xl md:text-5xl font-bold leading-tight mb-5">
            {pick(...IT_HERO.h1)}
          </h1>
          <p className="text-slate-200 text-lg max-w-2xl mb-8">
            {pick(...IT_HERO.sub)}
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <a href="#enquiry" className="inline-flex items-center justify-center rounded-lg bg-[var(--it-teal-dark)] hover:brightness-90 text-white font-semibold px-6 py-3">
              {t("Get a Free Quote", "फ्री कोटेशन पाएँ")}
            </a>
            {whatsappCta}
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4">
        <section className="py-14" aria-labelledby="services-h">
          <h2 id="services-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-8">{pick(...IT_HEADINGS.services)}</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {IT_SERVICES.map((s) => (
              <article key={s.key} className="border border-slate-200 rounded-xl p-6 bg-white">
                <h3 className="text-xl font-semibold mb-3">{pick(...s.title)}</h3>
                <ul className="space-y-2 text-slate-700">
                  {s.points.map((p) => (
                    <li key={p[0]} className="flex gap-2">
                      <FaCheckCircle className="text-[var(--it-teal-dark)] mt-1 shrink-0" aria-hidden="true" />
                      <span>{pick(...p)}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="pb-14" aria-labelledby="why-h">
          <h2 id="why-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-8">{pick(...IT_HEADINGS.why)}</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {IT_WHY.map((w) => (
              <div key={w[0]} className="bg-white border border-slate-200 rounded-xl p-6">
                <h3 className="font-semibold mb-2">{pick(w[0], w[1])}</h3>
                <p className="text-slate-700">{pick(w[2], w[3])}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="pb-14" aria-labelledby="process-h">
          <h2 id="process-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-8">{pick(...IT_HEADINGS.process)}</h2>
          <ol className="grid gap-4 md:grid-cols-5">
            {IT_STEPS.map((s, i) => (
              <li key={s[0]} className="border border-slate-200 rounded-xl p-4">
                <span className="text-[var(--it-teal-dark)] font-bold">{i + 1}</span>
                <h3 className="font-semibold my-1">{pick(s[0], s[1])}</h3>
                <p className="text-sm text-slate-700">{pick(s[2], s[3])}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="pb-14" aria-labelledby="work-h">
          <h2 id="work-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-8">{pick(...IT_HEADINGS.work)}</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {IT_PROJECTS.map((p) => (
              <div key={p[0]} className="border border-slate-200 rounded-xl p-6">
                <h3 className="font-semibold mb-2">{pick(p[0], p[1])}</h3>
                <p className="text-slate-700 mb-3">{pick(p[2], p[3])}</p>
                {p[4] && (
                  <a href={p[4]} className="text-[var(--it-teal-dark)] font-semibold underline" target="_blank" rel="noopener noreferrer">
                    {t("Visit the store", "स्टोर देखें")}
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="pb-14" aria-labelledby="faq-h">
          <h2 id="faq-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-6">{pick(...IT_HEADINGS.faq)}</h2>
          <div className="space-y-3">
            {IT_FAQS.map((f) => (
              <details key={f[0]} className="border border-slate-200 rounded-lg p-4">
                <summary className="font-semibold cursor-pointer">{pick(f[0], f[1])}</summary>
                <p className="mt-2 text-slate-700">{pick(f[2], f[3])}</p>
              </details>
            ))}
          </div>
          <p className="mt-5 flex flex-col sm:flex-row sm:items-center gap-3 text-slate-700">
            <span>{t("Still have questions? Chat with us on WhatsApp.", "अभी भी कोई सवाल है? WhatsApp पर हमसे बात करें।")}</span>
            {whatsappCta}
          </p>
        </section>

        <section id="enquiry" className="pb-20 scroll-mt-20" aria-labelledby="enq-h">
          <h2 id="enq-h" className="text-2xl md:text-3xl font-bold mb-2">{pick(...IT_HEADINGS.quote)}</h2>
          <p className="text-slate-700 mb-6">
            {t("Tell us what you need. Prefer chat? Message us directly on WhatsApp.", "बताइए आपको क्या चाहिए। चैट पसंद है? सीधे WhatsApp पर संदेश भेजें।")}
          </p>
          <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2">
            <input className={inputClass} name="name" value={form.name} onChange={onChange} required maxLength={100} placeholder={t("Your name *", "आपका नाम *")} aria-label={t("Your name", "आपका नाम")} autoComplete="name" />
            <input className={inputClass} name="businessName" value={form.businessName} onChange={onChange} required maxLength={100} placeholder={t("Business name *", "बिज़नेस का नाम *")} aria-label={t("Business name", "बिज़नेस का नाम")} autoComplete="organization" />
            <select className={inputClass} name="country" value={form.country} onChange={onChange} required aria-label={t("Country", "देश")} autoComplete="country-name">
              <option value="">{t("Country *", "देश *")}</option>
              {IT_COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {form.country === "Other" && (
              <input className={inputClass} type="text" name="otherCountry" value={form.otherCountry} onChange={onChange} required maxLength={60} placeholder={t("Your country name *", "आपके देश का नाम *")} aria-label={t("Your country name", "आपके देश का नाम")} autoComplete="country-name" />
            )}
            <input className={inputClass} name="mobile" value={form.mobile} onChange={onChange} required type="tel" inputMode="tel" pattern="\+[0-9 ()\-]{6,23}" maxLength={24} placeholder={t("Phone with country code * (e.g. +1 555…)", "देश कोड सहित फ़ोन * (जैसे +91 98…)")} aria-label={t("Phone number with country code", "देश कोड सहित फ़ोन नंबर")} autoComplete="tel" />
            <input className={inputClass} name="email" value={form.email} onChange={onChange} required maxLength={254} type="email" placeholder={t("Email *", "ईमेल *")} aria-label={t("Email", "ईमेल")} autoComplete="email" />
            <select className={inputClass} name="service" value={form.service} onChange={onChange} required aria-label={t("Required service", "ज़रूरी सेवा")}>
              <option value="">{t("Required service *", "ज़रूरी सेवा *")}</option>
              {IT_SERVICES.map((s) => (
                <option key={s.key} value={s.title[0]}>{pick(...s.title)}</option>
              ))}
            </select>
            <input className={inputClass} type="text" name="budget" value={form.budget} onChange={onChange} maxLength={60} placeholder={t("Budget (optional, any currency)", "बजट (वैकल्पिक, किसी भी करेंसी में)")} aria-label={t("Project budget (optional, any currency)", "प्रोजेक्ट बजट (वैकल्पिक, किसी भी करेंसी में)")} />
            <textarea className={`${inputClass} md:col-span-2`} name="details" value={form.details} onChange={onChange} required rows={5} maxLength={2000} placeholder={t("Project details *", "प्रोजेक्ट की जानकारी *")} aria-label={t("Project details", "प्रोजेक्ट की जानकारी")} />
            {/* Honeypot: hidden from people and assistive tech, bots fill it. */}
            <input type="text" name="website" value={form.website} onChange={onChange} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            <div className="md:col-span-2 flex flex-col sm:flex-row gap-3 items-start">
              <button type="submit" disabled={status === "sending"} className="rounded-lg bg-[var(--it-navy)] hover:brightness-125 disabled:opacity-60 text-white font-semibold px-6 py-3">
                {status === "sending" ? t("Sending…", "भेज रहे हैं…") : t("Send Enquiry", "पूछताछ भेजें")}
              </button>
              {whatsappCta}
            </div>
            {/* Reserved height so the status line appearing never shifts the page. */}
            <p role="status" className="md:col-span-2 min-h-12 text-sm">
              {status === "sent" && (
                <span className="text-green-700">{t("Thank you! Your enquiry was received. We will contact you soon.", "धन्यवाद! आपकी पूछताछ मिल गई। हम जल्द संपर्क करेंगे।")}</span>
              )}
              {status === "badcountry" && (
                <span className="text-red-700">{t("Please choose your country (and type its name if you chose Other).", "कृपया अपना देश चुनें (Other चुनने पर देश का नाम लिखें)।")}</span>
              )}
              {status === "badphone" && (
                <span className="text-red-700">{t("Please enter your phone number starting with + and the country code, e.g. +1 555 123 4567.", "कृपया फ़ोन नंबर + और देश कोड से शुरू करके लिखें, जैसे +91 98765 43210।")}</span>
              )}
              {status === "failed" && (
                <span className="text-red-700">{t("We could not send your enquiry. Please try again or message us on WhatsApp.", "आपकी पूछताछ नहीं भेजी जा सकी। कृपया फिर कोशिश करें या WhatsApp पर संदेश भेजें।")}</span>
              )}
            </p>
            <p className="md:col-span-2 text-xs text-slate-600">
              {pick(IT_PRIVACY_NOTE.en, IT_PRIVACY_NOTE.hi)}{" "}
              <Link to={IT_PRIVACY_POLICY_PATH} className="underline">{pick(IT_PRIVACY_LINK_LABEL.en, IT_PRIVACY_LINK_LABEL.hi)}</Link>
            </p>
          </form>
        </section>
      </div>
    </div>
  );
}

export default ITServices;

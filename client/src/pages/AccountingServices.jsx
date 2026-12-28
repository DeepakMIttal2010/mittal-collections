import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FaWhatsapp, FaCheckCircle } from "react-icons/fa";

import Seo from "../components/Seo";
import { useLanguage } from "../context/LanguageContext";
import { isHindiPath } from "../utils/hindiPath";
import { SITE_URL } from "../utils/siteUrl";
import { buildBreadcrumbJsonLd } from "../utils/breadcrumbJsonLd";
import { submitContactMessage } from "../services/contactService";
import { AC_PRIVACY_PATH } from "../config/acPaths";
import {
  AC_TITLE, AC_DESCRIPTION, AC_HERO, AC_HEADINGS, AC_SERVICES, AC_WHO, AC_WHY, AC_STEPS,
  AC_PRICING, AC_BOUNDARY, AC_FAQS, AC_BUSINESS_TYPES, AC_SERVICE_OPTIONS,
  buildAcEnquiryPayload, newAcRequestId, buildAcWhatsAppUrl, buildAcJsonLd,
} from "../config/accountingServices";

const EMPTY = { name: "", businessName: "", mobile: "", email: "", businessType: "", service: "", details: "", website: "" };
// What is typed but not sent yet, so opening the privacy policy (same tab) and coming back does not lose it.
// Memory only, never browser storage: gone on reload, on closing the tab, and after a successful send.
const draft = { form: EMPTY };

const inputClass =
  "w-full bg-white border border-slate-300 rounded-lg px-4 py-3 text-sm text-slate-800 placeholder:text-slate-500 focus:outline-2 focus:outline-[var(--acc-teal)]";

// /accounting-services and /hi/accounting-services are one component in two
// languages; the URL decides the language and the header toggle navigates
// between them (same pattern as ITServices.jsx).
function AccountingServices() {
  const { t, language, setLanguage } = useLanguage();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const isHindi = isHindiPath(pathname);
  const lang = isHindi ? "hi" : "en";
  const pick = (en, hi) => (isHindi ? hi : en);

  const [form, setForm] = useState(() => draft.form);
  useEffect(() => {
    draft.form = form;
  }, [form]);
  const [status, setStatus] = useState("idle"); // idle | sending | sent | failed

  const requestIdRef = useRef(newAcRequestId()); // one id per enquiry attempt

  const hasSyncedRef = useRef(false);
  useEffect(() => {
    if (!hasSyncedRef.current) {
      hasSyncedRef.current = true;
      if ((language === "hi") !== isHindi) setLanguage(isHindi ? "hi" : "en");
      return;
    }
    if ((language === "hi") === isHindi) return;
    navigate(language === "hi" ? "/hi/accounting-services" : "/accounting-services", { replace: true });
  }, [language, isHindi, setLanguage, navigate]);

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    if (form.website) return; // honeypot: real visitors never see this field
    setStatus("sending");
    const res = await submitContactMessage(buildAcEnquiryPayload(form, requestIdRef.current));
    if (res?.success) {
      setStatus("sent");
      setForm(EMPTY);
      requestIdRef.current = newAcRequestId();
    } else {
      setStatus("failed");
    }
  };

  const url = `${SITE_URL}${isHindi ? "/hi" : ""}/accounting-services`;
  const crumbs = [
    { name: pick("Home", "होम"), path: isHindi ? "/hi" : "/" },
    { name: pick("Accounting Services", "अकाउंटिंग सर्विसेज़") },
  ];
  const jsonLd = [buildBreadcrumbJsonLd(crumbs), ...buildAcJsonLd(isHindi, url, SITE_URL)];

  const whatsappCta = (
    <a
      href={buildAcWhatsAppUrl()}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold px-6 py-3"
    >
      <FaWhatsapp aria-hidden="true" /> {t("Chat on WhatsApp", "WhatsApp पर बात करें")}
    </a>
  );

  return (
    <div className="text-[var(--acc-ink)]">
      <Seo
        title={AC_TITLE[lang]}
        description={AC_DESCRIPTION[lang]}
        url={url}
        lang={lang}
        alternateLangs={[
          { lang: "en", url: `${SITE_URL}/accounting-services` },
          { lang: "hi", url: `${SITE_URL}/hi/accounting-services` },
          { lang: "x-default", url: `${SITE_URL}/accounting-services` },
        ]}
        jsonLd={jsonLd}
      />

      {/* Hero: text only, no image, so LCP is the heading and nothing shifts. */}
      <section className="bg-[var(--acc-navy)] text-white">
        <div className="max-w-5xl mx-auto px-4 py-14 md:py-20">
          <p className="text-[var(--acc-teal-light)] font-semibold mb-3">{AC_HERO.eyebrow}</p>
          <h1 className="text-3xl md:text-5xl font-bold leading-tight mb-5">{pick(...AC_HERO.h1)}</h1>
          <p className="text-slate-200 text-lg max-w-2xl mb-3">{pick(...AC_HERO.sub)}</p>
          <p className="text-slate-300 text-sm mb-8">{pick(...AC_HERO.note)}</p>
          <div className="flex flex-col sm:flex-row gap-3">
            <a href="#enquiry" className="inline-flex items-center justify-center rounded-lg bg-[var(--acc-teal-dark)] hover:brightness-90 text-white font-semibold px-6 py-3">
              {t("Send Enquiry", "पूछताछ भेजें")}
            </a>
            {whatsappCta}
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4">
        <section className="py-14" aria-labelledby="ac-services-h">
          <h2 id="ac-services-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-8">{pick(...AC_HEADINGS.services)}</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {AC_SERVICES.map((s) => (
              <article key={s.key} className="border border-slate-200 rounded-xl p-6 bg-white">
                <h3 className="text-xl font-semibold mb-3">{pick(...s.title)}</h3>
                <ul className="space-y-2 text-slate-700">
                  {s.points.map((p) => (
                    <li key={p[0]} className="flex gap-2">
                      <FaCheckCircle className="text-[var(--acc-teal-dark)] mt-1 shrink-0" aria-hidden="true" />
                      <span>{pick(...p)}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="pb-14" aria-labelledby="ac-who-h">
          <h2 id="ac-who-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-6">{pick(...AC_HEADINGS.who)}</h2>
          <ul className="flex flex-wrap gap-3">
            {AC_WHO.map((w) => (
              <li key={w[0]} className="bg-slate-100 text-slate-800 rounded-full px-4 py-2 text-sm font-medium">
                {pick(...w)}
              </li>
            ))}
          </ul>
        </section>

        <section className="pb-14" aria-labelledby="ac-why-h">
          <h2 id="ac-why-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-8">{pick(...AC_HEADINGS.why)}</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {AC_WHY.map((w) => (
              <div key={w[0]} className="bg-white border border-slate-200 rounded-xl p-6">
                <h3 className="font-semibold mb-2">{pick(w[0], w[1])}</h3>
                <p className="text-slate-700">{pick(w[2], w[3])}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="pb-14" aria-labelledby="ac-process-h">
          <h2 id="ac-process-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-8">{pick(...AC_HEADINGS.process)}</h2>
          <ol className="grid gap-4 md:grid-cols-5">
            {AC_STEPS.map((s, i) => (
              <li key={s[0]} className="border border-slate-200 rounded-xl p-4">
                <span className="text-[var(--acc-teal-dark)] font-bold">{i + 1}</span>
                <h3 className="font-semibold my-1">{pick(s[0], s[1])}</h3>
                <p className="text-sm text-slate-700">{pick(s[2], s[3])}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="pb-14" aria-labelledby="ac-pricing-h">
          <h2 id="ac-pricing-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-4">{pick(...AC_HEADINGS.pricing)}</h2>
          <div className="border border-[var(--acc-teal-line)] bg-[var(--acc-teal-tint)] rounded-xl p-6">
            <h3 className="font-semibold text-lg mb-2">{pick(...AC_PRICING.label)}</h3>
            <p className="text-slate-700">{pick(...AC_PRICING.text)}</p>
          </div>
        </section>

        <section className="pb-14" aria-labelledby="ac-boundary-h">
          <h2 id="ac-boundary-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-6">{pick(...AC_HEADINGS.boundary)}</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {[AC_BOUNDARY.does, AC_BOUNDARY.needs].map((box) => (
              <div key={box.title[0]} className="border border-slate-200 rounded-xl p-6">
                <h3 className="font-semibold mb-3">{pick(...box.title)}</h3>
                <ul className="space-y-2 text-slate-700 list-disc pl-5">
                  {box.items.map((it) => <li key={it[0]}>{pick(...it)}</li>)}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-slate-700">{pick(...AC_BOUNDARY.note)}</p>
        </section>

        <section className="pb-14" aria-labelledby="ac-faq-h">
          <h2 id="ac-faq-h" className="scroll-mt-24 text-2xl md:text-3xl font-bold mb-6">{pick(...AC_HEADINGS.faq)}</h2>
          <div className="space-y-3">
            {AC_FAQS.map((f) => (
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

        <section id="enquiry" className="pb-16 scroll-mt-24" aria-labelledby="ac-enq-h">
          <h2 id="ac-enq-h" className="text-2xl md:text-3xl font-bold mb-2">{pick(...AC_HEADINGS.enquiry)}</h2>
          <p className="text-slate-700 mb-2">
            {t("Tell us about your business. Prefer chat? Message us directly on WhatsApp.", "अपने बिज़नेस के बारे में बताइए। चैट पसंद है? सीधे WhatsApp पर संदेश भेजें।")}
          </p>
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-6">
            {t(
              "Please do not share bills, bank statements, PAN, GSTIN or any financial documents in this form. Document-sharing arrangements will be agreed with each client before any financial documents are exchanged.",
              "कृपया इस फ़ॉर्म में बिल, बैंक स्टेटमेंट, PAN, GSTIN या कोई वित्तीय दस्तावेज़ न भेजें। फ़ाइनेंशियल दस्तावेज़ साझा करने से पहले हर क्लाइंट के साथ साझा करने का तरीका तय किया जाएगा।",
            )}
          </p>
          <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2">
            <input className={inputClass} name="name" value={form.name} onChange={onChange} required maxLength={100} placeholder={t("Your name *", "आपका नाम *")} aria-label={t("Your name", "आपका नाम")} autoComplete="name" />
            <input className={inputClass} name="businessName" value={form.businessName} onChange={onChange} required maxLength={150} placeholder={t("Business name *", "बिज़नेस का नाम *")} aria-label={t("Business name", "बिज़नेस का नाम")} autoComplete="organization" />
            <input className={inputClass} name="mobile" value={form.mobile} onChange={onChange} required type="tel" inputMode="numeric" pattern="[0-9+ \-]{10,15}" placeholder={t("Mobile number *", "मोबाइल नंबर *")} aria-label={t("Mobile number", "मोबाइल नंबर")} autoComplete="tel" />
            <input className={inputClass} name="email" value={form.email} onChange={onChange} required type="email" placeholder={t("Email *", "ईमेल *")} aria-label={t("Email", "ईमेल")} autoComplete="email" />
            <select className={inputClass} name="businessType" value={form.businessType} onChange={onChange} required aria-label={t("Business type", "बिज़नेस का प्रकार")}>
              <option value="">{t("Business type *", "बिज़नेस का प्रकार *")}</option>
              {AC_BUSINESS_TYPES.map((b) => <option key={b[0]} value={b[0]}>{pick(...b)}</option>)}
            </select>
            <select className={inputClass} name="service" value={form.service} onChange={onChange} required aria-label={t("Service needed", "ज़रूरी सेवा")}>
              <option value="">{t("Service needed *", "ज़रूरी सेवा *")}</option>
              {AC_SERVICE_OPTIONS.map((s) => <option key={s[0]} value={s[0]}>{pick(...s)}</option>)}
            </select>
            <textarea className={`${inputClass} md:col-span-2`} name="details" value={form.details} onChange={onChange} required rows={4} maxLength={2000} placeholder={t("What do you need help with? *", "आपको किस काम में मदद चाहिए? *")} aria-label={t("Details", "जानकारी")} />
            {/* Honeypot: hidden from people and assistive tech, bots fill it. */}
            <input type="text" name="website" value={form.website} onChange={onChange} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            <div className="md:col-span-2 flex flex-col sm:flex-row gap-3 items-start">
              <button type="submit" disabled={status === "sending"} className="rounded-lg bg-[var(--acc-navy)] hover:brightness-125 disabled:opacity-60 text-white font-semibold px-6 py-3">
                {status === "sending" ? t("Sending…", "भेज रहे हैं…") : t("Send Enquiry", "पूछताछ भेजें")}
              </button>
              {whatsappCta}
            </div>
            {/* Reserved height so the status line appearing never shifts the page. */}
            <p role="status" className="md:col-span-2 min-h-12 text-sm">
              {status === "sent" && (
                <span className="text-green-700">{t("Thank you! Your enquiry was received. We will contact you soon.", "धन्यवाद! आपकी पूछताछ मिल गई। हम जल्द संपर्क करेंगे।")}</span>
              )}
              {status === "failed" && (
                <span className="text-red-700">{t("We could not send your enquiry. Please try again or message us on WhatsApp.", "आपकी पूछताछ नहीं भेजी जा सकी। कृपया फिर कोशिश करें या WhatsApp पर संदेश भेजें।")}</span>
              )}
            </p>
          </form>
          {/* The real, live policy page (admin-managed content), not a placeholder. */}
          <p className="text-sm text-slate-600">
            {t("The details you submit here are used only to respond to your enquiry. See our ", "आप यहाँ जो जानकारी भरते हैं, उसका इस्तेमाल सिर्फ़ आपकी पूछताछ का जवाब देने के लिए होता है। देखें हमारी ")}
            <Link to={AC_PRIVACY_PATH} className="text-[var(--acc-teal-dark)] underline font-semibold">
              {t("Privacy Policy", "गोपनीयता नीति")}
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

export default AccountingServices;

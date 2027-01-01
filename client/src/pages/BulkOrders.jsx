import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FaWhatsapp } from "react-icons/fa6";

import Seo from "../components/Seo";
import Breadcrumbs from "../components/Breadcrumbs";
import { useLanguage } from "../context/LanguageContext";
import { getCategories } from "../services/categoryService";
import { getSiteSettings } from "../services/settingsService";
import { imgUrl } from "../services/api";
import { trackBulkOrderClick } from "../utils/analytics";
import { buildBreadcrumbJsonLd } from "../utils/breadcrumbJsonLd";
import { isHindiPath } from "../utils/hindiPath";
import { SITE_URL } from "../utils/siteUrl";
import {
  BULK_CATEGORIES,
  BULK_CONTACT,
  BULK_DESCRIPTION,
  BULK_INTRO,
  BULK_NAME,
  BULK_NOTE,
  BULK_PATH,
  BULK_STEPS,
  BULK_STEPS_HEADING,
  BULK_TITLE,
  buildBulkOrderUrl,
  bulkPath,
} from "../config/bulkOrders";

const ALTERNATE_LANGS = [
  { lang: "en", url: `${SITE_URL}${BULK_PATH}` },
  { lang: "hi", url: `${SITE_URL}/hi${BULK_PATH}` },
  { lang: "x-default", url: `${SITE_URL}${BULK_PATH}` },
];
const BUTTON_CLASS =
  "flex items-center justify-center gap-2 w-full min-h-11 border-2 border-[#128C7E] text-[#0b6b60] bg-white hover:bg-[#dcf8e6] font-semibold rounded-full px-4 py-2.5 transition-colors";

function BulkOrders() {
  const { t, language, setLanguage } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const isHindi = isHindiPath(location.pathname);
  const i = isHindi ? 1 : 0;
  const [images, setImages] = useState({});
  const [phone, setPhone] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // The URL decides the language on first load; after that the header's language toggle moves to the
  // other URL -- same as NewArrivalsPage.jsx.
  const hasSyncedRef = useRef(false);
  useEffect(() => {
    if (!hasSyncedRef.current) {
      hasSyncedRef.current = true;
      if ((language === "hi") !== isHindi) setLanguage(isHindi ? "hi" : "en");
      return;
    }
    const wantHindi = language === "hi";
    if (wantHindi !== isHindi) navigate(bulkPath(wantHindi), { replace: true });
  }, [language, isHindi, setLanguage, navigate]);

  useEffect(() => {
    getCategories().then((res) => {
      if (res.success) setImages(Object.fromEntries(res.categories.map((c) => [c.slug, c.image])));
    });
    getSiteSettings().then((res) => {
      setPhone(res.settings?.phone || "");
      setSettingsLoaded(true);
    });
  }, []);

  const breadcrumbs = [{ name: t("Home", "होम"), path: isHindi ? "/hi" : "/" }, { name: BULK_NAME[i] }];

  const renderButton = (category) => {
    const label = (
      <>
        <FaWhatsapp aria-hidden="true" />
        {category.button[i]}
      </>
    );
    const href = buildBulkOrderUrl(phone, category);
    if (href) {
      return (
        <a
          href={href}
          onClick={() => trackBulkOrderClick(`page_${category.key}`, isHindi ? "hi" : "en")}
          target="_blank"
          rel="noopener noreferrer"
          className={BUTTON_CLASS}
        >
          {label}
        </a>
      );
    }
    // Holds the button's height until the shop number arrives.
    if (!settingsLoaded) return <div aria-hidden="true" className={`${BUTTON_CLASS} invisible`}>{label}</div>;
    return (
      <Link to="/contact" className={BUTTON_CLASS}>
        {BULK_CONTACT[i]}
      </Link>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-12">
      <Seo
        title={BULK_TITLE[i]}
        description={BULK_DESCRIPTION[i]}
        url={`${SITE_URL}${bulkPath(isHindi)}`}
        lang={isHindi ? "hi" : "en"}
        alternateLangs={ALTERNATE_LANGS}
        jsonLd={buildBreadcrumbJsonLd(breadcrumbs)}
      />
      <Breadcrumbs items={breadcrumbs} />

      <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-2">{BULK_NAME[i]}</h1>
      <p className="text-slate-600 mb-8 max-w-2xl">{BULK_INTRO[i]}</p>

      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {BULK_CATEGORIES.map((category) => (
          <li
            key={category.key}
            data-testid={`bulk-${category.key}`}
            className="flex flex-col border border-slate-200 rounded-xl overflow-hidden bg-white"
          >
            <div className="relative aspect-[4/3] bg-slate-100">
              {images[category.image] && (
                <img
                  src={imgUrl(images[category.image], "w_640,q_auto,f_auto")}
                  alt=""
                  width="640"
                  height="480"
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
            </div>
            <div className="flex flex-col flex-1 p-4">
              <h2 className="text-lg font-semibold text-slate-900">{category.title[i]}</h2>
              <p className="text-sm text-slate-600 mt-1 mb-4 flex-1">{category.text[i]}</p>
              {renderButton(category)}
              <div className="flex flex-wrap justify-center gap-x-4 mt-1">
                {category.browse.map((link) => (
                  <Link
                    key={link.path}
                    to={`${isHindi ? "/hi" : ""}/category/${link.path}`}
                    className="text-sm font-medium text-blue-800 hover:underline py-2"
                  >
                    {link.label[i]}
                  </Link>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ul>

      <section className="mt-12 max-w-3xl">
        <h2 className="text-xl font-semibold text-slate-900 mb-4">{BULK_STEPS_HEADING[i]}</h2>
        <ol className="list-decimal pl-5 space-y-2 text-slate-700">
          {BULK_STEPS.map((step) => (
            <li key={step[0]}>{step[i]}</li>
          ))}
        </ol>
        <p className="mt-6 text-sm text-slate-600">{BULK_NOTE[i]}</p>
      </section>
    </div>
  );
}

export default BulkOrders;

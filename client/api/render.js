// Serves crawlers (Googlebot, WhatsApp, Facebook, Twitter, etc.) a version
// of index.html with the real product/category/article/homepage title,
// description, OG tags and JSON-LD already in place — this is a
// client-side-rendered SPA, so the plain HTML response every bot sees by
// default is just the generic site shell, which is what was showing up in
// Search Console snippets and WhatsApp/Facebook link previews instead of
// the actual page.
//
// Routed here only for known bot user-agents (see vercel.json `has`
// rules) for every page type EXCEPT product pages, which route every
// visitor here — bot or real browser alike (2026-10-16, for LCP: see
// buildProductPrepaintHtml/getProductById's own comments). This
// function's own isBot check (BOT_USER_AGENT_RE, inside the handler)
// is what actually tells the two apart now that vercel.json's routing
// layer no longer always does.

// IT Services copy is shared with the React page (src/config/itServices.js,
// dependency-free) instead of being re-typed here, so bot HTML and the page
// cannot drift apart.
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
} from "../src/config/bulkOrders.js";
import {
  IT_SERVICES, IT_TITLE, IT_DESCRIPTION, IT_STEPS, IT_WHY, IT_PROJECTS, IT_FAQS,
  IT_HERO, IT_HEADINGS, buildItJsonLd, buildItWhatsAppUrl, IT_ABOUT, IT_TRUST, IT_TECH, IT_TECH_INTRO, IT_OTHER_INTRO, IT_OTHER_SERVICES, IT_MORE_SERVICES, IT_CTA} from "../src/config/itServices.js";
// Accounting Services copy: same idea, one shared config for page and bots.
import {
  AC_TITLE, AC_DESCRIPTION, AC_HERO, AC_HEADINGS, AC_SERVICES, AC_WHO, AC_WHY, AC_STEPS,
  AC_PRICING, AC_BOUNDARY, AC_FAQS, buildAcJsonLd, buildAcWhatsAppUrl,
} from "../src/config/accountingServices.js";

const SITE_NAME = "Mittal Collections";
const SITE_URL = "https://www.mittalcollections.com";
const API_BASE =
  process.env.VITE_API_URL || "https://mittal-collections-api.onrender.com";
// The homepage hero banner, cropped to the 1200x630 link-preview size —
// mirrors client/src/components/Seo.jsx's own DEFAULT_IMAGE (same asset,
// same reasoning: keep the two in sync since this file is the client-side
// component's server-rendered-for-bots counterpart).
const DEFAULT_IMAGE =
  "https://res.cloudinary.com/y2gghpvz/image/upload/w_1200,h_630,c_fill,g_auto,q_auto,f_auto/v1788778399/mittal-collections/b7qfxz8qsnqigmpttuyb.jpg";

// Mirrors client/src/utils/deliveryAreas.js — duplicated rather than
// imported since this file avoids pulling in anything from src/ (see
// this file's other constants above, all duplicated the same way).
// Keep both copies in sync.
const DELIVERY_AREAS = [
  "Vasundhara",
  "Vaishali",
  "Indirapuram",
  "Kaushambi",
  "Sahibabad",
  "Mohan Nagar",
  "Rajendra Nagar",
  "Lajpat Nagar",
  "Suryanagar",
  "Brij Vihar",
];

// Mirrors client/src/utils/localBusinessJsonLd.js exactly (same
// duplication reasoning as DELIVERY_AREAS above) — the homepage,
// /contact and /ghaziabad-home-furnishing-store STATIC_PAGES branches
// below each used to build their own one-off HomeGoodsStore object,
// which had drifted into three different, non-overlapping property
// sets (priceRange only on the homepage's, email only on /contact's,
// postalCode only on the Ghaziabad one) for what Google reads as ONE
// business entity (same "@id" on all three). Keep both copies of this
// function in sync.
const SUPPORT_HOURS_DAY_MAP = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

const parseSupportHours = (supportHours) => {
  if (!supportHours) return undefined;

  const match = supportHours
    .trim()
    .match(
      /^(\w{3})\s*-\s*(\w{3}):\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/i,
    );

  if (!match) return undefined;

  const [, fromDay, toDay, opens, closes] = match;
  const dayKeys = Object.keys(SUPPORT_HOURS_DAY_MAP);
  const fromIndex = dayKeys.indexOf(fromDay.toLowerCase());
  const toIndex = dayKeys.indexOf(toDay.toLowerCase());

  if (fromIndex === -1 || toIndex === -1 || toIndex < fromIndex) return undefined;

  const dayOfWeek = Object.values(SUPPORT_HOURS_DAY_MAP).slice(
    fromIndex,
    toIndex + 1,
  );

  return { "@type": "OpeningHoursSpecification", dayOfWeek, opens, closes };
};

const buildLocalBusinessJsonLd = (
  settings,
  { streetAddress, postalCode, includeAreaServed = false } = {},
) => {
  const address = streetAddress || settings.address;
  if (!address) return null;

  const openingHoursSpecification = parseSupportHours(settings.supportHours);

  return {
    "@context": "https://schema.org",
    "@type": "HomeGoodsStore",
    "@id": `${SITE_URL}/#business`,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    telephone: settings.phone || undefined,
    email: settings.email || undefined,
    priceRange: "₹₹",
    // Google's Rich Results Test flags this as a missing optional field
    // on the LocalBusiness item — reusing the same hero-banner crop
    // every other image/og:image on the site already falls back to,
    // rather than adding a new asset (2026-10-14).
    image: DEFAULT_IMAGE,
    ...(openingHoursSpecification && { openingHoursSpecification }),
    address: {
      "@type": "PostalAddress",
      streetAddress: address,
      addressLocality: "Ghaziabad",
      addressRegion: "Uttar Pradesh",
      addressCountry: "IN",
      ...(postalCode && { postalCode }),
    },
    ...(includeAreaServed && {
      areaServed: [
        ...DELIVERY_AREAS.map((area) => ({
          "@type": "Place",
          name: `${area}, Ghaziabad`,
        })),
        { "@type": "City", name: "Ghaziabad" },
      ],
    }),
    sameAs: [
      settings.facebook,
      settings.instagram,
      settings.twitter,
      settings.linkedin,
    ].filter(Boolean),
  };
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Mirrors Seo.jsx's own `fullTitle` logic exactly -- some STATIC_PAGES
// entries' `title` doubles as the visible <h1>/body heading text (see
// buildSimpleBodyHtml/buildArticleListBodyHtml/the /contact handler
// below), so the brand suffix is appended here, only at the actual
// <title>-tag consumption points, rather than baked into the shared
// string itself (which would leak "| Mittal Collections" into those
// headings too -- confirmed 9 of these entries were missing the
// suffix in the live <title> tag, a real mismatch against what a real
// visitor's browser tab shows for the same URL, 2026-10-19 audit).
const withBrandSuffix = (title) =>
  title && !title.includes(SITE_NAME) ? `${title} | ${SITE_NAME}` : title || SITE_NAME;

// Mirrors client/src/utils/truncateMetaDescription.js exactly -- a
// plain `.slice(0, 160)` cuts mid-word on this catalog's real
// description lengths roughly 2 out of 3 times (confirmed via a
// live-DOM audit, 2026-10-19), and this is the version Google actually
// indexes (bots get this file's output, not the client-rendered one).
function truncateAtWordBoundary(text, maxLength = 160) {
  if (!text || text.length <= maxLength) return text || "";
  const sliced = text.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(" ");
  const safe = lastSpace > 0 ? sliced.slice(0, lastSpace) : sliced;
  return safe.replace(/[\s,.;:—-]+$/, "");
}

// Mirrors client/src/components/Seo.jsx's safeJsonLdStringify exactly —
// see that file's comment for why plain JSON.stringify is unsafe here:
// a review's content (productJsonLd.review[].reviewBody, sourced from
// live customer reviews) can contain a literal "</script><script>"
// sequence that closes this tag early and opens a real one, regardless
// of JSON quoting. This is the bot-facing prerender path (Googlebot,
// WhatsApp/Facebook crawlers) so it needs its own copy, not just the
// client-side one.
const safeJsonLdStringify = (block) =>
  JSON.stringify(block).replace(/</g, "\\u003c");

// A slow/cold Render backend previously had no way to fail fast here —
// a plain `fetch()` with no timeout just hangs until Vercel's own
// function-duration limit kills it, wasting the whole budget instead of
// hitting the "fail open to plain shell" catch in the handler below
// quickly. 6s leaves headroom under Vercel's default limits while still
// being generous for a Render free/starter-tier cold start.
const fetchJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  return res.json();
};

// For a fetch whose data is genuinely non-essential to the page (reviews,
// Q&A, the rewards teaser) -- every caller already has a `.success ?  ...
// : fallback` branch for the case where the API itself returns
// `{success:false}`, but that branch was unreachable for the MORE common
// real-world failure (a timeout, a network blip, non-JSON output), since
// those make fetchJson's promise REJECT rather than resolve. Sitting
// inside the same `Promise.all` as the page's actual primary data (the
// product/category/homepage content), one flaky secondary fetch rejecting
// took the whole batch down with it, degrading a perfectly fine page to
// the generic fail-open shell. This never throws -- same `{success:
// false}` shape every caller already handles.
const safeFetchJson = async (url) => {
  try {
    return await fetchJson(url);
  } catch (error) {
    console.error(`safeFetchJson failed for ${url}:`, error.message);
    return { success: false };
  }
};

// Mirrors client/src/utils/stripHtml.js's intent (plain text for a meta
// description / JSON-LD description, not markup) but can't reuse that
// file as-is -- it goes through DOMPurify and a real `document`, neither
// of which exist in this serverless function's Node runtime. Loops the
// tag-strip to convergence rather than a single regex pass, for the same
// reason stripHtml.js avoids a single-pass regex (CodeQL: "incomplete
// multi-character sanitization" -- e.g. "<scr<script>ipt>" would
// otherwise reform "<script>" after only one pass).
const stripHtml = (html) => {
  let text = String(html || "")
    .replace(/<\/(p|li|div|h[1-6])>/gi, "</$1> ")
    .replace(/<br\s*\/?>/gi, " ");

  let previous;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, "");
  } while (text !== previous);

  // &amp; must decode LAST -- decoding it first would double-unescape a
  // literal "&amp;lt;" (an escaped ampersand followed by literal "lt;")
  // into an actual "<" instead of leaving it as the text "&lt;" (CodeQL:
  // "double escaping or unescaping").
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
};

const imgUrl = (path) => {
  if (!path) return path;
  return path.startsWith("http") ? path : `${API_BASE}${path}`;
};

// Same standalone Cloudinary-transform helpers as
// scripts/build-home-html.mjs's hero-snippet builder (duplicated rather
// than imported for the same reason documented there: that script runs
// as plain Node outside Vite, and this file is a separate Vercel
// serverless function — neither shares a bundle with client/src).
const isCloudinaryUploadUrl = (p) => {
  try {
    const u = new URL(p);
    return u.hostname === "res.cloudinary.com" && u.pathname.includes("/upload/");
  } catch {
    return false;
  }
};

// Mirrors client/src/services/api.js's imgUrl EXACTLY, including its
// f_auto -> f_webp rewrite (that file's own comment explains why: f_auto
// content-negotiation wasn't reliably varying by Accept at Vercel's edge
// cache, confirmed live in Deep SEO Round 6). A prepaint image must
// resolve to the IDENTICAL URL the real component requests once it
// mounts, or the browser treats them as two different resources and
// downloads the same photo twice instead of reusing the prepaint's
// already-in-flight/cached request -- found and fixed here, 2026-10-16,
// after the product-page prepaint shipped with a literal "f_auto" that
// never got this rewrite.
const cloudinaryTransform = (p, transform) => {
  if (!isCloudinaryUploadUrl(p)) return p;

  let resolved = transform.replace(/f_auto\b/, "f_webp");

  // Mirrors client/src/services/api.js's imgUrl c_limit fix exactly (see
  // that file's comment) -- without this, a smaller-than-requested source
  // photo gets upscaled and shipped blurry. Keeping both in sync matters
  // doubly here: a prepaint URL that doesn't match what the real
  // component requests once it mounts makes the browser download the
  // same photo twice instead of reusing the prepaint's request.
  if (/\bw_\d+/.test(resolved) && !/\bc_/.test(resolved)) {
    resolved = resolved.replace(/\bw_\d+/, (w) => `c_limit,${w}`);
  }

  return p.replace("/upload/", `/upload/${resolved}/`);
};

// A plain DOM sibling of #root (same "never place inside #root" rule
// scripts/build-home-html.mjs's own header comment explains in full --
// client/src/main.jsx uses createRoot().render(), not hydrateRoot(), so
// anything placed INSIDE #root survives mounting as orphaned, duplicate
// markup instead of being reconciled away). ProductDetails.jsx's own
// useLayoutEffect removes `#product-ssr-placeholder` synchronously
// before the browser's next paint -- a no-op once this is already gone.
// Deliberately only reproduces the single image block (the actual LCP
// element), using the exact Tailwind classes ProductDetails.jsx's own
// gallery container already uses (compiled CSS loads before body
// content either way, so these are already styled) -- not the full
// gallery/thumbnails/zoom UI, which would mean hand-maintaining a
// second copy of a page that changes far more often than the simple,
// stable homepage hero this same pattern was first built for.
function buildProductPrepaintHtml(mainImage) {
  if (!mainImage) return "";

  const src = cloudinaryTransform(mainImage, "w_1600,q_auto,f_auto");
  const srcset = isCloudinaryUploadUrl(mainImage)
    ? [400, 800, 1200, 1600]
        .map((w) => `${cloudinaryTransform(mainImage, `w_${w},q_auto,f_auto`)} ${w}w`)
        .join(", ")
    : "";

  return `<div id="product-ssr-placeholder" class="w-full min-w-0 max-w-6xl mx-auto px-4 py-12" aria-hidden="true">
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-12">
        <div class="min-w-0">
          <div class="relative overflow-hidden rounded-xl border border-slate-200 bg-white aspect-square">
            <img
              src="${escapeHtml(src)}"
              ${srcset ? `srcset="${escapeHtml(srcset)}"` : ""}
              sizes="(min-width: 1024px) 50vw, 100vw"
              alt=""
              fetchpriority="high"
              class="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>
    </div>`;
}

// Same reconciliation-safe sibling-of-#root technique as
// buildProductPrepaintHtml above -- CategoryPage.jsx's own
// useLayoutEffect removes `#category-ssr-placeholder` on mount. Only
// reproduces the product-image GRID (the actual LCP element on a
// listing page, same conclusion ProductGrid.jsx's own `priority` prop
// comment reaches), using ProductGrid.css/ProductCard.css's real class
// names (.product-grid/.product-card/.product-image) -- unlike
// ProductDetails' Tailwind-based layout, this grid's CSS is bespoke,
// but it's loaded in the same blocking stylesheet either way, so reusing
// the real classes works the same way. Wraps it in the same
// `lg:flex lg:gap-8` + hidden-below-lg `<aside>` CategoryPage.jsx uses,
// so desktop reserves the sidebar's width instead of the grid jumping
// sideways once the real page mounts -- on mobile (where this fix
// actually matters most, per the Lighthouse numbers that motivated it)
// that `<aside>` is `hidden` and takes no space, so the grid is already
// full-width exactly like the real one will be.
// Mirrors CategoryPage.jsx's sortProducts() default case exactly -- same
// two sequential STABLE sorts (JS Array.sort is stable, ES2019+), not a
// single combined comparator, so the tie-breaking behavior (in-stock is
// the effective primary key once both passes run; featured is the
// secondary key, inherited from the first pass; original array order is
// the final tie-breaker) matches byte-for-byte rather than approximating
// it. Needed because a visitor's actual first paint always starts at
// sortBy="featured" (CategoryPage.jsx's useState initial value, no URL
// param overrides it) -- the prepaint was previously taking products in
// raw API order instead, so the 4 cards it painted could be a visibly
// DIFFERENT set/order than the real page's first 4 (confirmed live,
// 2026-10-17, curtains/satin: prepaint showed Champagne/Teal/Navy/Purple,
// the real sorted page shows Navy/Purple/Red/Champagne -- Teal and Red
// swap into/out of the visible set entirely, not just reordered).
function sortProductsLikeDefaultView(products) {
  const sorted = [...products];
  sorted.sort((a, b) => (b.featured === true) - (a.featured === true));
  sorted.sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
  return sorted;
}

function buildCategoryPrepaintHtml(products) {
  const priorityProducts = sortProductsLikeDefaultView(products)
    .slice(0, 4)
    .filter((p) => p.image);
  if (priorityProducts.length === 0) return "";

  const cards = priorityProducts
    .map((p, i) => {
      const src = cloudinaryTransform(imgUrl(p.image), "w_400,q_auto,f_auto");
      const srcset = isCloudinaryUploadUrl(imgUrl(p.image))
        ? [200, 400, 600]
            .map((w) => `${cloudinaryTransform(imgUrl(p.image), `w_${w},q_auto,f_auto`)} ${w}w`)
            .join(", ")
        : "";
      return `<div class="product-card">
        <div class="product-image">
          <img
            src="${escapeHtml(src)}"
            ${srcset ? `srcset="${escapeHtml(srcset)}"` : ""}
            sizes="(min-width: 1024px) 270px, (min-width: 768px) 29vw, 45vw"
            alt=""
            ${i === 0 ? 'fetchpriority="high"' : ""}
            class="w-full h-full object-cover"
          />
        </div>
      </div>`;
    })
    .join("\n");

  return `<div id="category-ssr-placeholder" class="max-w-7xl mx-auto px-4 py-8" aria-hidden="true">
      <div class="lg:flex lg:gap-8 lg:items-start">
        <aside class="hidden lg:block w-64 shrink-0"></aside>
        <div class="flex-1 min-w-0">
          <div class="product-grid">
            ${cards}
          </div>
        </div>
      </div>
    </div>`;
}

// Shared by every buildXBodyHtml helper below — a real <nav> a crawler's
// non-JS first pass can read, not just the JSON-LD BreadcrumbList
// (buildBreadcrumbJsonLd) which only ever lived in <head> as structured
// data, never as visible text.
const buildBreadcrumbHtml = (breadcrumbItems) =>
  breadcrumbItems
    .map((item) =>
      item.path
        ? `<a href="${escapeHtml(`${SITE_URL}${item.path}`)}">${escapeHtml(item.name)}</a>`
        : `<span>${escapeHtml(item.name)}</span>`,
    )
    .join(" &gt; ");

// Mirrors client/src/utils/rankGuides.js (render.js can't import client
// ESM) -- keep both identical. Up to 3 of a category's guides for one
// product, best title/product-name word overlap first.
const GUIDE_IGNORED_WORDS = new Set(["with", "inch", "inches", "pillow", "covers", "from"]);
const guideWords = (text) => (text || "").toLowerCase().match(/[a-z]{4,}/g) || [];
const rankGuidesForProduct = (articles, productName, categoryId, limit = 3) => {
  const nameWords = new Set(guideWords(productName).filter((w) => !GUIDE_IGNORED_WORDS.has(w)));
  const seen = new Set();
  return (Array.isArray(articles) ? articles : [])
    // Only guides that say they belong to this category: a server without
    // the ?category= filter returns every article, with no category field.
    .filter((a) => a && categoryId && String(a.category) === String(categoryId))
    .filter((a) => typeof a.slug === "string" && a.slug && a.title && !seen.has(a.slug) && seen.add(a.slug))
    .map((article, index) => ({ article, index, score: new Set(guideWords(article.title).filter((w) => nameWords.has(w))).size }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(({ article }) => article);
};

// The product page's "Buying guides" block (BuyingGuides.jsx) for bots --
// a guide without a Hindi title links to its English page, same as the
// component, since its /hi/ URL would only redirect there.
const buildBuyingGuidesHtml = (guides, isHindi) => {
  if (!guides.length) return "";
  const items = guides
    .map((article) => {
      const hindi = isHindi && Boolean(article.titleHi);
      const href = `${SITE_URL}${hindi ? "/hi" : ""}/articles/${encodeURIComponent(article.slug)}`;
      const title = hindi ? article.titleHi : article.title;
      const excerpt = hindi ? article.excerptHi || article.excerpt : article.excerpt;
      return `<li>
        <a href="${escapeHtml(href)}">${escapeHtml(title)}</a>
        ${excerpt ? `<p>${escapeHtml(excerpt)}</p>` : ""}
      </li>`;
    })
    .join("\n");
  const heading = isHindi ? "खरीदने से पहले पढ़ें" : "Buying guides";
  return `<nav aria-label="${heading}">
      <h2>${heading}</h2>
      <ul>
        ${items}
      </ul>
    </nav>`;
};

// Real, visible HTML for a product page's <body> — same reasoning as
// buildCategoryBodyHtml below (added first, for category pages, after a
// confirmed live Soft 404 on table-covers; extended here to product
// pages since those matter even more for long-tail search — most of the
// 1,000+ products this catalog is working toward are reached through a
// product page, not a category page). Specs list only includes fields
// that are actually set, since most products don't use every one
// (variant products have no flat size/color, for instance).
const buildProductBodyHtml = (
  product,
  plainDescription,
  offerPrice,
  offerStock,
  breadcrumbItems,
  galleryImages,
  isHindi = false,
  relatedProducts = [],
  buyingGuides = [],
) => {
  const breadcrumbHtml = buildBreadcrumbHtml(breadcrumbItems);
  const displayName = isHindi ? product.nameHi : product.name;

  const specs = isHindi
    ? [
        ["ब्रांड", product.brandHi || product.brand],
        ["फैब्रिक", product.fabricHi || product.fabric],
        ["रंग", product.color],
        ["पैटर्न", product.pattern],
        ["साइज़", localizeSizeHi(product.size)],
      ].filter(([, value]) => value)
    : [
        ["Brand", product.brand],
        ["Fabric", product.fabric],
        ["Color", product.color],
        ["Pattern", product.pattern],
        ["Size", product.size],
      ].filter(([, value]) => value);

  const specsHtml = specs
    .map(([label, value]) => `<li>${escapeHtml(label)}: ${escapeHtml(value)}</li>`)
    .join("\n");

  // Per-photo alt text, matching ProductDetails.jsx's client-rendered
  // version (`${name} - photo ${i+1}`) -- every gallery image used to
  // get the identical alt string here, diluting per-image indexing
  // signal across a multi-photo product's entire gallery.
  const imagesHtml = galleryImages
    .map(
      (url, i) =>
        `<img src="${escapeHtml(url)}" alt="${escapeHtml(displayName)} - photo ${i + 1}" />`,
    )
    .join("\n");

  // Same card markup as buildCategoryBodyHtml's productsHtml -- a
  // product page was otherwise a dead end beyond one breadcrumb link
  // for a non-JS crawler, despite ProductDetails.jsx already building
  // this exact related-products list client-side (SEO/conversion
  // audit, 2026-10-20).
  const relatedProductsHtml = relatedProducts
    .map((rp) => {
      const slug = rp.slug || "";
      const productPath = slug ? `/product/${rp._id}/${slug}` : `/product/${rp._id}`;
      const href = `${SITE_URL}${isHindi && rp.nameHi ? `/hi${productPath}` : productPath}`;
      const relatedDisplayName = isHindi && rp.nameHi ? rp.nameHi : rp.name;
      const relatedImg = imgUrl(rp.image);

      return `<li>
        <a href="${escapeHtml(href)}">
          ${relatedImg ? `<img src="${escapeHtml(relatedImg)}" alt="${escapeHtml(relatedDisplayName)}" />` : ""}
          <span>${escapeHtml(relatedDisplayName)}</span>
          <span>₹${escapeHtml(rp.price)}</span>
        </a>
      </li>`;
    })
    .join("\n");

  return `
    <nav aria-label="breadcrumb">${breadcrumbHtml}</nav>
    <h1>${escapeHtml(displayName)}</h1>
    ${imagesHtml}
    <p>₹${escapeHtml(offerPrice)} — ${offerStock > 0 ? (isHindi ? "उपलब्ध" : "In Stock") : isHindi ? "स्टॉक में नहीं" : "Out of Stock"}</p>
    ${specs.length > 0 ? `<ul>${specsHtml}</ul>` : ""}
    ${plainDescription ? `<p>${escapeHtml(plainDescription)}</p>` : ""}
    ${
      relatedProductsHtml
        ? `<nav aria-label="${isHindi ? "संबंधित उत्पाद" : "Related products"}">
      <h2>${isHindi ? "संबंधित उत्पाद" : "Related Products"}</h2>
      <ul>
        ${relatedProductsHtml}
      </ul>
    </nav>`
        : ""
    }
    ${buildBuyingGuidesHtml(buyingGuides, isHindi)}
  `;
};

// Real, visible HTML for the page <body> — not just the <head> meta tags
// and JSON-LD injectMeta() below already handles. Confirmed live
// (2026-10-02): every bot-served page's body was a bare
// `<div id="root"></div>` (the real product grid only ever renders
// client-side, which this prerender path deliberately bypasses for
// bots) — and /category/table-covers came back from Search Console's
// URL Inspection as "Soft 404" despite having 26 real products and full
// JSON-LD, because a body with no distinguishing text is indistinguishable
// from a genuinely-empty/removed page to that classifier. This gives
// Googlebot's first-pass (non-JS) crawl the same product list a real
// visitor's browser renders, not just a head-only shell.
// Duplicated from client/src/pages/CategoryPage.jsx's getSizeHelpLinks()
// rather than imported (same reason as this file's other standalone
// data/helper duplicates -- this is a separate serverless function, not
// part of the client bundle). That client-side map already links each
// category to its matching guide article for real human visitors, but
// bots never ran the JS that renders it -- a category page was a dead
// end with no path to the content Mittal Collections had already
// written for it (SEO/conversion audit, 2026-10-20).
const CATEGORY_GUIDE_LINKS = {
  bedsheets: [
    {
      path: "/articles/bedsheet-size-guide-which-size-fits-single-double-queen-king-beds",
      label: "Size Guide",
      labelHi: "साइज़ गाइड",
    },
  ],
  // Missed when this map was first built -- CategoryPage.jsx's own
  // getSizeHelpLinks() links curtains to the interactive size
  // calculator (not an article, unlike every other category here), so
  // this category's guide link was never ported into the bot-facing
  // map at all, leaving the curtains category page with zero guide
  // link for a non-JS crawler (found live, 2026-10-20 verification
  // pass -- the other 10 categories in this map were all confirmed
  // working, this one entry was simply never added).
  curtains: [
    {
      path: "/curtain-size-calculator",
      label: "Size Calculator",
      labelHi: "साइज़ कैलकुलेटर",
    },
  ],
  doormats: [
    {
      path: "/articles/doormat-size-guide-which-size-for-entrance-bedroom-bathroom-kitchen",
      label: "Size Guide",
      labelHi: "साइज़ गाइड",
    },
    {
      path: "/articles/how-to-choose-the-right-doormat",
      label: "Buying Guide",
      labelHi: "खरीद गाइड",
    },
  ],
  towels: [
    {
      path: "/articles/towel-size-guide-which-size-for-face-hand-bath-cleaning",
      label: "Size Guide",
      labelHi: "साइज़ गाइड",
    },
  ],
  "cushion-covers": [
    {
      path: "/articles/cushion-cover-size-guide-standard-sizes-what-we-stock",
      label: "Size Guide",
      labelHi: "साइज़ गाइड",
    },
  ],
  cushions: [
    {
      path: "/articles/pillows-vs-cushions-fill-and-firmness-guide",
      label: "Fill Guide",
      labelHi: "फिल गाइड",
    },
  ],
  "mattress-covers": [
    {
      path: "/articles/mattress-cover-guide-pvc-waterproof-vs-cotton-which-one-do-you-need",
      label: "Buying Guide",
      labelHi: "खरीद गाइड",
    },
  ],
  "table-covers": [
    {
      path: "/articles/table-cover-guide-pvc-lace-vs-clear-vinyl-vs-cotton-which-one-fits-your-table",
      label: "Buying Guide",
      labelHi: "खरीद गाइड",
    },
  ],
  "table-runners": [
    {
      path: "/articles/table-runner-guide-cotton-velvet-jacquard-lace-which-one-for-which-occasion",
      label: "Buying Guide",
      labelHi: "खरीद गाइड",
    },
  ],
  "hotel-linen": [
    {
      path: "/articles/hotel-bedsheet-buying-guide-gsm-fabric-what-hotels-should-look-for",
      label: "Buying Guide",
      labelHi: "खरीद गाइड",
    },
  ],
  comforters: [
    {
      path: "/articles/comforter-size-guide-single-vs-double-what-gsm-actually-means",
      label: "Size Guide",
      labelHi: "साइज़ गाइड",
    },
  ],
};

const buildCategoryBodyHtml = (
  heading,
  bodyText,
  breadcrumbItems,
  products,
  categorySlug,
  subcategories,
  isHindi = false,
  about = null,
) => {
  const breadcrumbHtml = buildBreadcrumbHtml(breadcrumbItems);
  const categoryUrlPrefix = isHindi ? `${SITE_URL}/hi` : SITE_URL;

  // Every subcategory under this category, grouped by groupLabel — real
  // crawlable links regardless of which group a subcategory belongs to
  // (the client-side CategoryPage.jsx pill row only shows one "primary"
  // group at a time; this flat, complete listing exists purely so no
  // subcategory is ever JS-only-discoverable, not to mirror that UI).
  const subcategoryLinksHtml =
    subcategories && subcategories.length > 0
      ? (() => {
          const byGroup = new Map();
          for (const s of subcategories) {
            const list = byGroup.get(s.groupLabel) || [];
            list.push(s);
            byGroup.set(s.groupLabel, list);
          }
          return [...byGroup.entries()]
            .map(
              ([groupLabel, items]) => `<section>
            <h2>${escapeHtml((isHindi ? friendlyGroupLabelHi(groupLabel) : friendlyGroupLabel(groupLabel)) || "Shop by")}</h2>
            <ul>
              ${items
                .map(
                  (s) =>
                    `<li><a href="${escapeHtml(`${categoryUrlPrefix}/category/${categorySlug}/${s.slug}`)}">${escapeHtml(isHindi ? s.nameHi || s.name : s.name)}</a></li>`,
                )
                .join("\n")}
            </ul>
          </section>`,
            )
            .join("\n");
        })()
      : "";

  const productsHtml = products
    .map((p) => {
      const slug = p.slug || "";
      const productPath = slug ? `/product/${p._id}/${slug}` : `/product/${p._id}`;
      // Only links to the Hindi product page when one actually exists
      // (p.nameHi) -- same "don't advertise an untranslated /hi/ URL"
      // rule used everywhere else, so a product that somehow lacks a
      // Hindi name still gets a real, working (English) link here
      // rather than a broken/redirecting one.
      const href = `${SITE_URL}${isHindi && p.nameHi ? `/hi${productPath}` : productPath}`;
      const displayName = isHindi && p.nameHi ? p.nameHi : p.name;
      const img = imgUrl(p.image);

      return `<li>
        <a href="${escapeHtml(href)}">
          ${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(displayName)}" />` : ""}
          <span>${escapeHtml(displayName)}</span>
          <span>₹${escapeHtml(p.price)}</span>
        </a>
      </li>`;
    })
    .join("\n");

  // Only articles have a /hi version. The curtain size calculator has no
  // Hindi route, so prefixing it sent Hindi pages' bot links to a 404.
  const guideLinks = CATEGORY_GUIDE_LINKS[categorySlug] || [];
  const guideLinksHtml = guideLinks
    .map((g) => {
      const prefix = g.path.startsWith("/articles/") ? categoryUrlPrefix : SITE_URL;
      return `<li><a href="${escapeHtml(`${prefix}${g.path}`)}">${escapeHtml(isHindi ? g.labelHi : g.label)}</a></li>`;
    })
    .join("\n");

  return `
    <nav aria-label="breadcrumb">${breadcrumbHtml}</nav>
    <h1>${escapeHtml(heading)}</h1>
    ${bodyText ? `<p>${escapeHtml(bodyText)}</p>` : ""}
    ${subcategoryLinksHtml}
    ${guideLinksHtml ? `<ul>${guideLinksHtml}</ul>` : ""}
    <ul>
      ${productsHtml}
    </ul>
    ${
      about?.paragraphs?.length
        ? `<section><h2>${escapeHtml(about.heading)}</h2>${about.paragraphs.map((para) => `<p>${escapeHtml(para)}</p>`).join("")}</section>`
        : ""
    }
  `;
};

// Shared by both the English (/category/...) and Hindi (/hi/category/...)
// branches below -- takes an already-resolved categorySlug/subcategorySlug
// rather than reading raw parts[] itself, specifically so neither caller
// has to duplicate this ~90-line block with its own hand-adjusted parts[]
// offsets (the English and Hindi URL shapes put categorySlug/
// subcategorySlug at different indices -- a second, naively-adapted copy
// of this logic is exactly the kind of easy-to-miss index-shift bug this
// factoring exists to rule out by construction).
//
// Category/Subcategory now have descriptionHi/subtitleHi alongside
// nameHi (added 2026-10-20 -- see bodyText below), content backfill
// in progress. Until every category/subcategory has real Hindi text,
// the Hindi branch's body text and meta description fall back to the
// English description/subtitle, same partial-translation convention
// already used elsewhere on this site.
// Mirrors client/src/utils/subcategorySeoName.js (render.js can't import
// client ESM) -- keep both in sync. See that file for the reasoning.
const SEO_PHRASE_GROUPS = new Set(["By Material", "By Brand"]);
function subcategorySeoName(subcategoryName, groupLabel, categoryName) {
  const sub = (subcategoryName || "").trim();
  const category = (categoryName || "").trim();
  if (!sub || !category || !SEO_PHRASE_GROUPS.has(groupLabel)) return null;
  if (/\s/.test(sub)) return null;
  const stem = category.toLowerCase().replace(/s$/, "");
  if (sub.toLowerCase().includes(stem)) return null;
  return `${sub} ${category}`;
}

// ---- mirrors of client helpers (render.js can't import client ESM) ----
// Keep in sync with CategoryPage.jsx's friendlyGroupLabel/friendlyGroupLabelHi.
const friendlyGroupLabel = (groupLabel) =>
  ({ "By Type": "Type", "By Material": "Material", Size: "Popular Dimensions", "Bed Size": "Bed Type" })[groupLabel] ||
  groupLabel;
const friendlyGroupLabelHi = (groupLabel) =>
  ({
    "By Type": "प्रकार",
    "By Material": "मटीरियल",
    Size: "लोकप्रिय आयाम",
    "Bed Size": "बेड टाइप",
    "By Brand": "ब्रांड",
    "By Pattern": "पैटर्न",
    "By Design": "डिज़ाइन",
  })[groupLabel] || groupLabel;

// Keep in sync with client/src/utils/localizeSize.js.
const SIZE_RULES_HI = [
  [/\bFits mattress up to ([\d.]+(?:\s*x\s*[\d.]+)?)\s*ft,\s*height up to ([\d.]+)"/gi, '$1 फीट तक के गद्दे पर फिट, ऊंचाई $2" तक'],
  [/\bSet of (\d+) Cushion Covers\b/gi, "$1 कुशन कवर का सेट"],
  [/\bSet of (\d+) Cushions\b/gi, "$1 कुशन का सेट"],
  [/\bBook-Style Gift Box\b/gi, "बुक-स्टाइल गिफ्ट बॉक्स"],
  [/\bStandard Single Bed Size\b/gi, "स्टैंडर्ड सिंगल बेड साइज़"],
  [/\bPillow (?:Covers?|Cases)\b/gi, "तकिया कवर"],
  [/\bFitted Bed ?sheet\b/gi, "फिटेड बेडशीट"],
  [/\bBed ?sheet\b/gi, "बेडशीट"],
  [/\bZig Zag\b/gi, "ज़िग-ज़ैग"],
  [/\bDrop\b/gi, "ड्रॉप"],
  [/\bHeight\b/gi, "ऊंचाई"],
  [/\bInch(?:es)?\b/gi, "इंच"],
  [/\bcm\b/gi, "सेमी"],
  [/\bft\b/gi, "फीट"],
  [/\b(\d+) included\b/gi, "$1 शामिल"],
];
const localizeSizeHi = (size) =>
  size ? SIZE_RULES_HI.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), size) : size;

// The delivery lead-in of category meta descriptions, per language (a Hindi
// page used to get the English phrase in the middle of Hindi text). Only
// the local Ghaziabad promise: delivery is limited to eligible Uttar
// Pradesh PIN codes, so no wider coverage claim belongs here, and the
// 24-hour promise holds only in selected PIN codes (DELIVERY_AREAS).
const deliveryLine = (isHindi) =>
  isHindi ? "गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी" : "24-hour delivery in selected Ghaziabad PIN codes";

// A subcategory that is the only one in its group used to ALWAYS be
// canonicalised to its parent category, on the assumption that it shows the
// same products. That's only true when it holds every one of the
// category's products (comforters / Microfibre, 17 of 17); a genuine subset
// (doormats / Anti-Slip, 9 of 22) is its own page and must keep its own
// canonical + sitemap entry. Same rule in render.js, sitemap.js and
// CategoryPage.jsx -- keep them identical. Without counts (older API) it
// falls back to the old behaviour.
const subcategoryCoversWholeCategory = (sub, category) =>
  typeof sub?.productCount !== "number" ||
  typeof category?.productCount !== "number" ||
  sub.productCount >= category.productCount;

async function buildCategoryMeta({ categorySlug, subcategorySlug, isHindi }) {
  const data = await fetchJson(`${API_BASE}/api/categories`);

  if (!data.success) return null;

  const category = data.categories?.find((c) => c.slug === categorySlug);
  if (!category) return null;

  // Same rule Articles already enforce (see ArticleDetail.jsx / this
  // file's article branch): a /hi/ URL only exists once there's a real
  // Hindi name to serve there, otherwise redirect to the English page
  // instead of silently falling back to an English name under a /hi/
  // URL (which would also disagree with sitemap.js, which already
  // gates its own nameHi-aware entries). Dormant today -- every
  // category currently has nameHi -- but a future category added
  // without an immediate Hindi backfill shouldn't get a live, crawlable
  // half-translated /hi/ page.
  // Uses category.slug (the matched DB record), not the raw categorySlug
  // request param, even though the preceding .find() guarantees they're
  // equal here -- a static analyzer can't see that equality, only that
  // category.slug's taint originates from the trusted categories fetch
  // rather than the URL. See codeql_cross_function_sanitizer_limit.
  if (isHindi && !category.nameHi) {
    return { redirect: `${SITE_URL}/category/${category.slug}` };
  }

  // Fetched unconditionally (not just when a subcategory segment is
  // present) so every category page -- not only subcategory detail
  // pages -- can link to its own subcategories as real <a> tags (see
  // buildCategoryBodyHtml). Before this, a subcategory whose groupLabel
  // wasn't "By Material" or "By Type" (e.g. "Size", "Bed Size") had NO
  // non-JS-discoverable link anywhere except sitemap.xml itself.
  const subRes = await fetchJson(`${API_BASE}/api/subcategories`);
  const categorySubcategories = (subRes.subcategories || []).filter(
    (s) => s.category?._id === category._id,
  );

  let subcategory = null;
  let subcategoryIsOnlyGroupOption = false;
  if (subcategorySlug) {
    subcategory = categorySubcategories.find((s) => s.slug === subcategorySlug);
    // A subcategory slug that doesn't resolve is the same "genuinely
    // doesn't exist" case product/article already 404 on below.
    if (!subcategory) return null;

    // Same nameHi gate as the category check above, one level down --
    // same category.slug/subcategory.slug reasoning applies here too.
    if (isHindi && !subcategory.nameHi) {
      return { redirect: `${SITE_URL}/category/${category.slug}/${subcategory.slug}` };
    }

    // Mirrors CategoryPage.jsx's activeSubcategoryIsOnlyGroupOption: a
    // subcategory that's the sole member of its own group renders the
    // exact same product grid as the parent category -- canonicalize to
    // the parent (within the same language) rather than let Google see
    // two URLs with identical content.
    const ownGroupCount = categorySubcategories.filter(
      (s) => s.groupLabel === subcategory.groupLabel,
    ).length;
    subcategoryIsOnlyGroupOption = ownGroupCount === 1 && subcategoryCoversWholeCategory(subcategory, category);
  }

  const urlPrefix = isHindi ? `${SITE_URL}/hi` : SITE_URL;
  const url = subcategoryIsOnlyGroupOption
    ? `${urlPrefix}/category/${category.slug}`
    : `${urlPrefix}/category/${category.slug}${subcategorySlug ? `/${subcategorySlug}` : ""}`;

  const displayCategoryName = isHindi ? category.nameHi || category.name : category.name;
  const displaySubcategoryName = subcategory
    ? isHindi
      ? subcategory.nameHi || subcategory.name
      : subcategory.name
    : null;

  const categoryPath = `${isHindi ? "/hi" : ""}/category/${category.slug}`;
  const breadcrumbItems = [
    { name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" },
    ...(subcategory ? [{ name: displayCategoryName, path: categoryPath }] : []),
    { name: subcategory ? displaySubcategoryName : displayCategoryName },
  ];

  // Same lead-in CategoryPage.jsx's <Seo> uses, extended with the
  // subcategory's own name so it isn't just the parent category's copy
  // repeated verbatim.
  const seoPhrase =
    subcategory && !isHindi
      ? subcategorySeoName(subcategory.name, subcategory.groupLabel, category.name)
      : null;
  // Title, h1 and description lead-in are built exactly like
  // CategoryPage.jsx's, so a bot and a visitor see the same page (they had
  // drifted: "Sub | Cat" vs "Sub - Cat", and the client-only Cotton Double
  // Bedsheets title).
  const isCottonDoubleBedsheets = category.slug === "bedsheets" && subcategory?.slug === "double-bed-size";
  const pageTitle = isCottonDoubleBedsheets
    ? isHindi
      ? "कॉटन डबल बेडशीट"
      : "Cotton Double Bedsheets"
    : subcategory
      ? seoPhrase || `${displaySubcategoryName} - ${displayCategoryName}`
      : displayCategoryName;
  // Hand-written search copy (Category/Subcategory SEO fields) wins
  // when filled -- same rule as CategoryPage.jsx.
  const seoSource = subcategory || category;
  const customSeoTitle = (isHindi ? seoSource.seoTitleHi : seoSource.seoTitle) || "";
  const customSeoDescription = (isHindi ? seoSource.seoDescriptionHi : seoSource.seoDescription) || "";
  const aboutParagraphs = ((isHindi ? seoSource.aboutTextHi : seoSource.aboutText) || "")
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean);
  const title = `${customSeoTitle || pageTitle} | ${SITE_NAME}`;
  const headingText = subcategory
    ? seoPhrase || `${displayCategoryName} / ${displaySubcategoryName}`
    : displayCategoryName;
  // descriptionHi/subtitleHi now exist (see Category.js/Subcategory.js --
  // SEO/conversion audit, 2026-10-20) -- still falls back to the English
  // text if a given category/subcategory hasn't been backfilled yet,
  // same partial-translation convention this file already uses
  // elsewhere, but no longer permanently blocked on a full backfill
  // before ANY Hindi hub page gets real body text.
  const bodyText = subcategory
    ? (isHindi ? subcategory.subtitleHi : "") || subcategory.subtitle || ""
    : (isHindi ? category.descriptionHi : "") || category.description || "";
  const description = truncateAtWordBoundary(
    customSeoDescription || `${pageTitle}: ${deliveryLine(isHindi)}${isHindi ? "।" : "."} ${bodyText}`.trim(),
  );

  // Mirrors CategoryPage.jsx's itemListJsonLd -- same endpoints/params it
  // uses (getProductsByCategory / getProductsBySubcategory), capped the
  // same way. A carousel rich result only needs a representative sample.
  // On the Hindi category page, link each product to its /hi/product/...
  // URL (live since PR #272) when it has a Hindi name, same "don't
  // advertise an untranslated /hi/ URL" guard used in buildCategoryBodyHtml
  // above -- a product that somehow lacks nameHi still gets a real,
  // working English URL instead of a broken one.
  const productsQuery = subcategory
    ? `subcategory=${encodeURIComponent(subcategory._id)}`
    : `category=${encodeURIComponent(category._id)}`;
  const productsData = await fetchJson(`${API_BASE}/api/products?${productsQuery}`);
  const categoryProducts = productsData.success ? productsData.products || [] : [];
  const itemListJsonLd = categoryProducts.length > 0 && {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: categoryProducts.slice(0, 50).map((p, i) => {
      const productSlug = p.slug || "";
      const productPath = productSlug ? `/product/${p._id}/${productSlug}` : `/product/${p._id}`;
      return {
        "@type": "ListItem",
        position: i + 1,
        url: `${SITE_URL}${isHindi && p.nameHi ? `/hi${productPath}` : productPath}`,
      };
    }),
  };

  const enUrl = `${SITE_URL}/category/${category.slug}${!subcategoryIsOnlyGroupOption && subcategorySlug ? `/${subcategorySlug}` : ""}`;
  const hiUrl = `${SITE_URL}/hi/category/${category.slug}${!subcategoryIsOnlyGroupOption && subcategorySlug ? `/${subcategorySlug}` : ""}`;

  return {
    title,
    description,
    image: imgUrl(category.image) || DEFAULT_IMAGE,
    url,
    lang: isHindi ? "hi" : "en",
    alternateLangs: [
      { lang: "en", url: enUrl },
      { lang: "hi", url: hiUrl },
      { lang: "x-default", url: enUrl },
    ],
    ogType: "website",
    jsonLd: [buildBreadcrumbJsonLd(breadcrumbItems), itemListJsonLd].filter(Boolean),
    // Full list, not the JSON-LD block's 50-item cap above — this is
    // meant to mirror what a real visitor's browser actually renders
    // (Google's guidelines on dynamic rendering expect bots and real
    // users to see materially the same content, not an artificially
    // trimmed version), and no category here has anywhere near enough
    // products yet for 50 to matter in practice.
    bodyHtml: buildCategoryBodyHtml(
      headingText,
      bodyText,
      breadcrumbItems,
      categoryProducts,
      category.slug,
      categorySubcategories,
      isHindi,
      {
        heading: `${isHindi ? "जानकारी:" : "About"} ${seoPhrase || (isHindi ? seoSource.nameHi || seoSource.name : seoSource.name)}`,
        paragraphs: aboutParagraphs,
      },
    ),
    // Real-user-only, same pattern as buildProductMeta's own preloadData/
    // prepaintHtml (see its comment) -- categorySlug/subcategorySlug ride
    // along so CategoryPage.jsx can confirm this preload actually matches
    // the page it landed on before using it, same safety check
    // productService.js's getProductById does by `_id`. Deliberately NOT
    // including settings/bundleRules here (CategoryPage.jsx's own
    // Promise.all also fetches those) -- the bundle-discount banner isn't
    // the LCP element and isn't worth replicating render.js's reach into
    // settings just to shave one more parallel fetch.
    preloadData: {
      categorySlug: category.slug,
      subcategorySlug: subcategory?.slug || null,
      categories: data.categories,
      subcategories: subRes.subcategories || [],
      products: categoryProducts,
    },
    preloadKey: "__PRELOADED_CATEGORY__",
    prepaintHtml: buildCategoryPrepaintHtml(categoryProducts),
  };
}

// Articles and policy pages (privacy/returns/shipping/terms) both already
// store their body as real, admin-authored HTML (`<p>`/`<h2>`/etc, the
// same shape ArticleDetail.jsx / the policies page render client-side) —
// trusted content, not raw user input, so it's embedded as-is rather than
// escaped (escaping it would show literal "<p>" tags as text instead of
// rendering them).
// Mirrors client/src/utils/localizeContentLinks.js (render.js can't import
// client ESM) -- keep both identical. See that file for the reasoning.
const HINDI_TWIN = /^\/($|category\/|product\/|articles(\/|$))/;
const INTERNAL_HREF = /href="(?:https?:\/\/(?:www\.)?mittalcollections\.com)?(\/[^"]*)"/g;
const localizeContentLinksHi = (html) =>
  (html || "").replace(INTERNAL_HREF, (match, path) => {
    const base = path.replace(/^\/hi(?=[/?#]|$)/, "") || "/";
    if (!HINDI_TWIN.test(base)) return `href="${base}"`;
    return `href="${base === "/" ? "/hi" : `/hi${base}`}"`;
  });

const buildRichContentBodyHtml = (breadcrumbItems, heading, contentHtml) => `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(heading)}</h1>
    ${contentHtml || ""}
  `;

// For the handful of pages with no richer content than their own
// title/description (STATIC_PAGES, /contact, /ghaziabad-home-furnishing-
// store, the homepage) — still real visible text instead of an empty
// body, just a single paragraph rather than a full article/product/
// category's worth of content, since there's nothing more specific to
// give a crawler for these.
const buildSimpleBodyHtml = (breadcrumbItems, heading, description) => `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(heading)}</h1>
    ${description ? `<p>${escapeHtml(description)}</p>` : ""}
  `;

// /it-services and /hi/it-services: the full landing page as plain HTML
// (same sections and wording as src/pages/ITServices.jsx, from one shared
// config), so crawlers get the services, process, work and FAQ.
const buildItServicesBodyHtml = (isHindi, breadcrumbItems) => {
  const i = isHindi ? 1 : 0;
  const li = (items) => `<ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>`;
  return `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <p>${escapeHtml(IT_HERO.eyebrow)}</p>
    <h1>${escapeHtml(IT_HERO.h1[i])}</h1>
    <p>${escapeHtml(IT_HERO.sub[i])}</p>
    ${li(IT_TRUST.map((x) => x[i]))}
    <section>
      <h2>${escapeHtml(IT_HEADINGS.about[i])}</h2>
      <p>${escapeHtml(IT_ABOUT.lead[i])}</p>
      <p>${escapeHtml(IT_ABOUT.body[i])}</p>
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.services[i])}</h2>
      ${IT_SERVICES.map((s) => `<article><h3>${escapeHtml(s.title[i])}</h3>${li(s.points.map((p) => p[i]))}</article>`).join("")}
      <h3>${escapeHtml(IT_HEADINGS.more[i])}</h3>
      ${IT_MORE_SERVICES.map((m) => `<h4>${escapeHtml(m.title[i])}</h4><p>${escapeHtml(m.desc[i])}</p>`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.tech[i])}</h2>
      <p>${escapeHtml(IT_TECH_INTRO[i])}</p>
      ${IT_TECH.map((g) => `<h3>${escapeHtml(g.title[i])}</h3>${li(g.items)}`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.why[i])}</h2>
      ${IT_WHY.map((w) => `<h3>${escapeHtml(w[i])}</h3><p>${escapeHtml(w[i + 2])}</p>`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.process[i])}</h2>
      <ol>${IT_STEPS.map((st) => `<li><h3>${escapeHtml(st[i])}</h3><p>${escapeHtml(st[i + 2])}</p></li>`).join("")}</ol>
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.work[i])}</h2>
      ${IT_PROJECTS.map((p) => `<h3>${escapeHtml(p[i])}</h3><p>${escapeHtml(p[i + 2])}</p>${p[4] ? `<a href="${escapeHtml(p[4])}">${escapeHtml(p[i])}</a>` : ""}`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.others[i])}</h2>
      <p>${escapeHtml(IT_OTHER_INTRO[i])}</p>
      ${IT_OTHER_SERVICES.map((o) => (o.current ? `<h3>${escapeHtml(o.title[i])}</h3>` : `<h3><a href="${escapeHtml(o.url || SITE_URL + o.path[i])}">${escapeHtml(o.title[i])}</a></h3>`) + `<p>${escapeHtml(o.desc[i])}</p>`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.faq[i])}</h2>
      ${IT_FAQS.map((f) => `<h3>${escapeHtml(f[i])}</h3><p>${escapeHtml(f[i + 2])}</p>`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.cta[i])}</h2>
      <p>${escapeHtml(IT_CTA.text[i])}</p>
    </section>
    <section>
      <h2>${escapeHtml(IT_HEADINGS.quote[i])}</h2>
      <p><a href="${escapeHtml(buildItWhatsAppUrl())}">WhatsApp</a></p>
    </section>
  `;
};

// /accounting-services and /hi/accounting-services: the full landing page as
// plain HTML (same sections and wording as src/pages/AccountingServices.jsx,
// from one shared config).
const buildAccountingBodyHtml = (isHindi, breadcrumbItems) => {
  const i = isHindi ? 1 : 0;
  const li = (items) => `<ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>`;
  const box = (b) => `<h3>${escapeHtml(b.title[i])}</h3>${li(b.items.map((x) => x[i]))}`;
  return `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <p>${escapeHtml(AC_HERO.eyebrow)}</p>
    <h1>${escapeHtml(AC_HERO.h1[i])}</h1>
    <p>${escapeHtml(AC_HERO.sub[i])}</p>
    <p>${escapeHtml(AC_HERO.note[i])}</p>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.services[i])}</h2>
      ${AC_SERVICES.map((s) => `<article><h3>${escapeHtml(s.title[i])}</h3>${li(s.points.map((p) => p[i]))}</article>`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.who[i])}</h2>
      ${li(AC_WHO.map((w) => w[i]))}
    </section>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.why[i])}</h2>
      ${AC_WHY.map((w) => `<h3>${escapeHtml(w[i])}</h3><p>${escapeHtml(w[i + 2])}</p>`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.process[i])}</h2>
      <ol>${AC_STEPS.map((st) => `<li><h3>${escapeHtml(st[i])}</h3><p>${escapeHtml(st[i + 2])}</p></li>`).join("")}</ol>
    </section>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.pricing[i])}</h2>
      <h3>${escapeHtml(AC_PRICING.label[i])}</h3>
      <p>${escapeHtml(AC_PRICING.text[i])}</p>
    </section>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.boundary[i])}</h2>
      ${box(AC_BOUNDARY.does)}
      ${box(AC_BOUNDARY.needs)}
      <p>${escapeHtml(AC_BOUNDARY.note[i])}</p>
    </section>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.faq[i])}</h2>
      ${AC_FAQS.map((f) => `<h3>${escapeHtml(f[i])}</h3><p>${escapeHtml(f[i + 2])}</p>`).join("")}
    </section>
    <section>
      <h2>${escapeHtml(AC_HEADINGS.enquiry[i])}</h2>
      <p><a href="${escapeHtml(buildAcWhatsAppUrl())}">WhatsApp</a></p>
    </section>
  `;
};

// /bulk-orders and /hi/bulk-orders: same sections, wording and enquiry links as src/pages/BulkOrders.jsx, from one shared config.
const buildBulkOrdersBodyHtml = (isHindi, breadcrumbItems, phone) => {
  const i = isHindi ? 1 : 0;
  const enquiryLink = (category) => {
    const url = buildBulkOrderUrl(phone, category);
    return url
      ? `<a href="${escapeHtml(url)}">${escapeHtml(category.button[i])}</a>`
      : `<a href="${SITE_URL}/contact">${escapeHtml(BULK_CONTACT[i])}</a>`;
  };
  return `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(BULK_NAME[i])}</h1>
    <p>${escapeHtml(BULK_INTRO[i])}</p>
    <ul>${BULK_CATEGORIES.map(
      (c) =>
        `<li><h2>${escapeHtml(c.title[i])}</h2><p>${escapeHtml(c.text[i])}</p>${enquiryLink(c)}${c.browse.map((b) => `<a href="${SITE_URL}${isHindi ? "/hi" : ""}/category/${b.path}">${escapeHtml(b.label[i])}</a>`).join(" ")}</li>`,
    ).join("")}</ul>
    <h2>${escapeHtml(BULK_STEPS_HEADING[i])}</h2>
    <ol>${BULK_STEPS.map((s) => `<li>${escapeHtml(s[i])}</li>`).join("")}</ol>
    <p>${escapeHtml(BULK_NOTE[i])}</p>
  `;
};

const trendingProductPath = (p) => (p.slug ? `/product/${p._id}/${p.slug}` : `/product/${p._id}`);

// One <section> per category -- heading, product links, "View all" link --
// as plain crawlable links. Shared by /trending and /gifting, whose pages
// both render category sections that way (TrendingPage.jsx, GiftingPage.jsx).
const buildCategorySectionsHtml = (sections) =>
  sections
    .map(({ category, products }) => {
      const items = products
        .map(
          (p) =>
            `<li><a href="${escapeHtml(`${SITE_URL}${trendingProductPath(p)}`)}">${escapeHtml(p.name)}</a> - ₹${escapeHtml(p.price)}</li>`,
        )
        .join("\n");
      return `<section>
      <h2>${escapeHtml(category.name)}</h2>
      <ul>${items}</ul>
      <p><a href="${escapeHtml(`${SITE_URL}/category/${category.slug}`)}">View all ${escapeHtml(category.name)}</a></p>
    </section>`;
    })
    .join("\n");

// /trending: mirrors TrendingPage.jsx's category sections.
const buildTrendingBodyHtml = (breadcrumbItems, heading, description, sections) => {
  const sectionsHtml = buildCategorySectionsHtml(sections);

  return `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(description)}</p>
    ${sectionsHtml}
  `;
};

// Hand-made copy of the English text in client/src/data/giftingGuide.js
// (render.js can't import client ESM). GiftingPage.jsx shows it under the
// product grid; bots get the same words here -- never text on only one
// side (scripts/render-gifting.test.mjs compares the two).
const GIFTING_GUIDE_EN = {
  heading: "Choosing a Home Furnishing Gift",
  paragraphs: [
    "Bedsheets, comforters and dohars make thoughtful gifts for everyday use. They are suitable choices for housewarmings (griha pravesh), weddings and festive occasions. Every product in our gifting collection ships in gift-box or book-fold packaging, so it is ready to gift without separate wrapping.",
    "A bedsheet set can be a practical choice for a couple or a new home. Comforters and dohars are useful options for seasonal gifting. When choosing a design, consider the recipient's room colours and personal preferences.",
  ],
  link: {
    before: "Looking specifically for gift-ready bedsheet sets? Explore our ",
    text: "Gift Bedsheets",
    after: " collection.",
    path: "/category/bedsheets/gift-bedsheet",
  },
  delivery:
    "You can browse from anywhere in India. Delivery is currently available to eligible PIN codes in Uttar Pradesh — check your PIN code before ordering. For bulk or corporate gifting enquiries, contact us on WhatsApp.",
};

const buildGiftingGuideHtml = () => {
  const g = GIFTING_GUIDE_EN;
  return `<section>
      <h2>${escapeHtml(g.heading)}</h2>
      ${g.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n      ")}
      <p>${escapeHtml(g.link.before)}<a href="${escapeHtml(`${SITE_URL}${g.link.path}`)}">${escapeHtml(g.link.text)}</a>${escapeHtml(g.link.after)}</p>
      <p>${escapeHtml(g.delivery)}</p>
    </section>`;
};

// /gifting: the visitor's category sections (first 8 per section, same
// order) followed by the gifting guide. With no sections (API down) the
// visitor still sees the guide, so the bot does too.
const buildGiftingBodyHtml = (breadcrumbItems, heading, description, sections) => `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(description)}</p>
    ${buildCategorySectionsHtml(sections)}
    ${buildGiftingGuideHtml()}
  `;

// /curtain-size-calculator: the visitor's static sections in page order
// (intro, how-to-measure + guide link, size chart, FAQ). The interactive
// result and its live stock line are left out -- they depend on a
// visitor's measurements and on stock that changes daily.
const buildCurtainCalculatorBodyHtml = (breadcrumbItems) => {
  const c = CURTAIN_PAGE_EN;
  const link = (path, text) => `<a href="${escapeHtml(`${SITE_URL}${path}`)}">${escapeHtml(text)}</a>`;
  const rows = c.sizes.rows
    .map(
      (r) =>
        `<tr><td>${link(r.path, r.label)}</td><td>${escapeHtml(r.fits)}</td><td>${escapeHtml(r.use)}</td></tr>`,
    )
    .join("\n");
  const faqs = CURTAIN_FAQS_EN.map((f) => `<h3>${escapeHtml(f.q)}</h3>\n      <p>${escapeHtml(f.a)}</p>`).join("\n      ");
  return `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(c.heading)}</h1>
    <p>${escapeHtml(c.intro)}</p>
    <section>
      <h2>${escapeHtml(c.measure.heading)}</h2>
      <p>${escapeHtml(c.measure.text)}</p>
      <p>${escapeHtml(c.measure.guidePrompt)}${link(c.measure.guidePath, c.measure.guideLinkText)}</p>
    </section>
    <section>
      <h2>${escapeHtml(c.sizes.heading)}</h2>
      <p>${escapeHtml(c.sizes.intro)}</p>
      <table>
        <thead><tr><th>${escapeHtml(c.sizes.columns.size)}</th><th>${escapeHtml(c.sizes.columns.fits)}</th><th>${escapeHtml(c.sizes.columns.use)}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
    <section>
      <h2>${escapeHtml(c.faqHeading)}</h2>
      ${faqs}
    </section>
  `;
};

// /ghaziabad-home-furnishing-store: the visitor's sections in page order
// (GhaziabadStore.jsx). walkInOpen = GHAZIABAD_WALK_IN_OPEN in production;
// a parameter so the test can check both states. No phone -> no Call Us
// block, no categories (API down) -> no Shop by Category block, exactly as
// the visitor's page renders them.
const buildGhaziabadBodyHtml = ({ breadcrumbItems, walkInOpen, phone, categories }) => {
  const c = GHAZIABAD_COPY_EN;
  const link = (path, text) => `<a href="${escapeHtml(`${SITE_URL}${path}`)}">${escapeHtml(text)}</a>`;
  const bullets = c.bullets
    .map((parts) => `<li>${parts.map((p) => (typeof p === "string" ? escapeHtml(p) : link(p.path, p.text))).join("")}</li>`)
    .join("\n        ");
  // Same rule as src/utils/ghaziabadStoreCopy.js's listableCategories
  // (active, with a slug and a name); G7 checks both with one fixture.
  const categoryLinks = (Array.isArray(categories) ? categories : [])
    .filter((cat) => cat && typeof cat.slug === "string" && cat.slug && cat.name && cat.isActive !== false)
    .map((cat) => `<li>${link(`/category/${cat.slug}`, cat.name)}</li>`)
    .join("\n        ");
  return `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(c.heading)}</h1>
    <p>${escapeHtml(c.tagline)}</p>
    <p>${escapeHtml(c.subTagline)}</p>
    <p>${escapeHtml(c.intro)}</p>
    <ul class="gz-bullets">
        ${bullets}
    </ul>
    <section>
      <h2>${escapeHtml(c.visit.heading)}</h2>
      <p>${escapeHtml(c.visit.address)}</p>
      ${walkInOpen ? "" : `<p>${escapeHtml(c.visit.walkInNote)}</p>`}
    </section>
    ${phone ? `<section>
      <h2>${escapeHtml(c.call.heading)}</h2>
      <p><a href="tel:${escapeHtml(phone)}">${escapeHtml(phone)}</a></p>
    </section>` : ""}
    <section>
      <h2>${escapeHtml(c.delivery.heading)}</h2>
      <p>${escapeHtml(c.delivery.text)}</p>
      <p>${escapeHtml(DELIVERY_AREAS.join(", "))}</p>
    </section>
    ${categoryLinks ? `<section>
      <h2>${escapeHtml(c.categoriesHeading)}</h2>
      <ul>
        ${categoryLinks}
      </ul>
    </section>` : ""}
    <section>
      <h2>${escapeHtml(c.questions.heading)}</h2>
      <p>${escapeHtml(c.questions.text)}</p>
      <p>${link(c.questions.cta.path, c.questions.cta.text)}</p>
    </section>
  `;
};

// ItemList for /gifting: URLs only (no price/stock, so nothing in the
// structured data can go stale), page order, each URL once.
const buildGiftingItemListJsonLd = (sections) => {
  const urls = [...new Set(sections.flatMap((s) => s.products).map((p) => `${SITE_URL}${trendingProductPath(p)}`))];
  if (!urls.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: urls.map((url, i) => ({ "@type": "ListItem", position: i + 1, url })),
  };
};

// Same ItemList shape the category pages use (URLs only, no price/offer
// claims), in on-page order.
const buildTrendingItemListJsonLd = (sections) => {
  const products = sections.flatMap((s) => s.products);
  if (!products.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: products.map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: `${SITE_URL}${trendingProductPath(p)}`,
    })),
  };
};

// /articles and /hi/articles used to render through buildSimpleBodyHtml
// above (via the generic STATIC_PAGES branch), which gave a bot nothing
// but a breadcrumb + h1 + one boilerplate paragraph -- zero links to any
// of the real articles underneath it. A live GSC check (2026-10-09)
// confirmed Google crawled exactly that thin body and excluded the page
// ("Crawled - currently not indexed") while the individual article pages
// themselves rank fine (they get their own real content via the
// parts[0]==="articles" branch below). Mirrors buildCategoryBodyHtml's
// existing real-<ul>-of-links pattern instead of inventing a new one.
const buildArticleListBodyHtml = (breadcrumbItems, heading, intro, articles, isHindi) => {
  const articleLinksHtml = articles
    .map((a) => {
      const title = isHindi ? a.titleHi : a.title;
      const excerpt = isHindi ? a.excerptHi || a.excerpt : a.excerpt;
      const href = `${SITE_URL}${isHindi ? "/hi" : ""}/articles/${a.slug}`;

      return `<li>
        <a href="${escapeHtml(href)}">${escapeHtml(title)}</a>
        ${excerpt ? ` — ${escapeHtml(excerpt)}` : ""}
      </li>`;
    })
    .join("\n");

  return `
    <nav aria-label="breadcrumb">${buildBreadcrumbHtml(breadcrumbItems)}</nav>
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(intro)}</p>
    <ul>
      ${articleLinksHtml}
    </ul>
  `;
};

// The homepage is the single most-crawled, highest-authority page on
// the site -- real links to a category here pass that straight through
// to pages Google has otherwise been slow to prioritize crawling (see
// [[crawl_indexation_audit_2026-09-28]]: Table Covers/Table Runners
// sitting at "URL is unknown to Google" despite being in the sitemap).
// Mirrors the client-side homepage's CategoryQuickLinks + ShopByNeed
// sections -- every category, plus every subcategory -- as real
// crawlable <a> tags, not just the single generic paragraph this body
// used to be. Deliberately NOT filtered to "By Material"/"By Type" the
// way the earlier version was -- that filter silently dropped every
// "Size"/"Bed Size"-grouped subcategory from the one page on the site
// with the most crawl authority, which a live GSC ground-truth scan
// (2026-10-07) confirmed left several of them sitting at "Discovered -
// currently not indexed" with no other non-JS-discoverable link at all
// (see buildCategoryBodyHtml's own subcategory-links addition, the
// same day, for the other half of this fix).
const buildHomeBodyHtml = (
  heading,
  description,
  categories,
  subcategories,
  isHindi = false,
  { productSections = [], faqs = [] } = {},
) => {
  const urlPrefix = isHindi ? "/hi" : "";
  // Real product links + the FAQ as text: the bot homepage was categories
  // only (~320 words, 0 product links) while a visitor's homepage shows
  // trending/new products and the FAQ (~4,000 words) -- Google expects a
  // dynamically rendered page to carry the same content a user sees.
  const productSectionsHtml = productSections
    .filter((section) => section.products.length)
    .map((section) => {
      const items = section.products
        .map((p) => {
          const productPath = p.slug ? `/product/${p._id}/${p.slug}` : `/product/${p._id}`;
          const href = `${SITE_URL}${isHindi && p.nameHi ? `/hi${productPath}` : productPath}`;
          const name = isHindi && p.nameHi ? p.nameHi : p.name;
          return `<li><a href="${escapeHtml(href)}">${escapeHtml(name)}</a> - ₹${escapeHtml(p.price)}</li>`;
        })
        .join("\n");
      return `<section><h2>${escapeHtml(section.heading)}</h2><ul>${items}</ul></section>`;
    })
    .join("\n");
  const faqHtml = faqs.length
    ? `<section><h2>${isHindi ? "अक्सर पूछे जाने वाले सवाल" : "Frequently Asked Questions"}</h2>${faqs
        .map((f) => `<h3>${escapeHtml(f.name)}</h3><p>${escapeHtml(f.acceptedAnswer.text)}</p>`)
        .join("")}</section>`
    : "";
  const categoryLinksHtml = categories
    .map(
      (c) =>
        `<li><a href="${escapeHtml(`${SITE_URL}${urlPrefix}/category/${c.slug}`)}">${escapeHtml(isHindi ? c.nameHi || c.name : c.name)}</a></li>`,
    )
    .join("\n");

  const categoryMap = new Map(categories.map((c) => [c._id, c]));
  const shopByNeedHtml = subcategories
    .map((s) => {
      const category = categoryMap.get(s.category?._id);
      if (!category) return "";
      // English anchor text uses the natural search phrase where one exists
      // ("Satin Curtains", not just "Satin") -- GSC shows those queries
      // landing on the homepage instead of the subcategory page.
      const label = isHindi ? s.nameHi || s.name : subcategorySeoName(s.name, s.groupLabel, category.name) || s.name;
      return `<li><a href="${escapeHtml(`${SITE_URL}${urlPrefix}/category/${category.slug}/${s.slug}`)}">${escapeHtml(label)}</a></li>`;
    })
    .join("\n");

  return `
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(description)}</p>
    <nav aria-label="Shop by category">
      <h2>${isHindi ? "कैटेगरी के अनुसार खरीदें" : "Shop by Category"}</h2>
      <ul>
        ${categoryLinksHtml}
      </ul>
    </nav>
    ${
      shopByNeedHtml
        ? `<nav aria-label="Shop by need">
      <h2>${isHindi ? "ज़रूरत के अनुसार खरीदें" : "Shop by Need"}</h2>
      <ul>
        ${shopByNeedHtml}
      </ul>
    </nav>`
        : ""
    }
    ${productSectionsHtml}
    ${faqHtml}
    <p><a href="${escapeHtml(`${SITE_URL}${urlPrefix}/articles`)}">${isHindi ? "गाइड और आइडियाज़ देखें" : "Browse our guides & ideas"}</a></p>
  `;
};

// /curtain-size-calculator copy for bots. Hand-kept English copy of
// src/utils/curtainCalculator.js's FAQS_EN and PAGE_COPY_EN (render.js can't
// import client ESM); scripts/render-curtain-calculator.test.mjs fails if
// a word differs from what a visitor sees (CS-01/CS-04, 2026-11-22/23).
const CURTAIN_FAQS_EN = [
  {
    q: "How do I calculate curtain size from window measurements?",
    a: "Measure your window's width, and the drop from where the rod will sit down to the floor, in inches. The calculator adds the rod overhang, multiplies by your chosen fullness (1.5x is standard, 2x for a fuller look), tells you how many of our 4 ft wide panels to hang and whether the 7×4 ft or 9×4 ft length fits.",
  },
  {
    q: "How do I calculate curtain rod length?",
    a: "Rod length = window width + overhang on each side. For an outside-mount rod, add 4–6 inches of overhang per side so the curtain can fully clear the window when opened. Enter your window width above and pick \"Outside Mount\" to get the exact rod length.",
  },
  {
    q: "Does this calculator work in inches or feet?",
    a: "Enter your measurements in inches (the most common way windows are measured in India). Our curtains are sold in feet, written length × width — 7×4 ft (84 x 48 inches) and 9×4 ft (108 x 48 inches) — and the calculator matches your measurements to one of these.",
  },
  {
    q: "How much fabric width do I need for curtains?",
    a: "For a natural, gathered drape, the total curtain width should be 1.5–2.5 times your rod length — 1.5x is standard and 2x gives a fuller look. Each of our panels is 4 ft (48 inches) wide, so the calculator tells you how many panels to hang side by side.",
  },
  {
    q: "What curtain sizes do you sell?",
    a: "Our eyelet curtains come in two sizes, written length × width: 7×4 ft for windows (rod about 7 ft from the floor) and 9×4 ft for doors and tall windows (rod about 9 ft from the floor). Every panel is 4 ft wide — for a wider window, hang more panels side by side.",
  },
];

const CURTAIN_PAGE_EN = {
  heading: "Curtain Size Calculator",
  intro:
    "Measure your window once, answer a few quick questions, and see which of our curtains fits — 7×4 ft or 9×4 ft — and how many 4 ft panels you need.",
  measure: {
    heading: "How to measure your window for curtains",
    text: "Use a metal tape measure, not cloth, for accuracy. For width, measure the window frame edge to edge — the calculator adds the overhang and fullness for you. For length, decide first where the rod will sit (usually 4–6 inches above the frame), then measure straight down from the rod to the floor and pick how the curtain should meet the floor.",
    guidePrompt: "Prefer a written, step-by-step version? ",
    guideLinkText: "Read our full curtain measurement guide →",
    guidePath: "/articles/curtain-measurement-guide",
  },
  sizes: {
    heading: "Our Curtain Sizes",
    intro:
      "Every panel is 4 ft (48 inches) wide. Sizes are written length × width. For a wider window, hang more panels side by side.",
    columns: { size: "Size", fits: "Fits", use: "Best For" },
    rows: [
      { label: "7×4 ft", path: "/category/curtains/7x4-ft", fits: 'Rod up to 84" (7 ft) from the floor', use: "Windows" },
      { label: "9×4 ft", path: "/category/curtains/9x4-ft", fits: 'Rod up to 108" (9 ft) from the floor', use: "Doors and tall windows" },
    ],
  },
  faqHeading: "Frequently Asked Questions",
};

// /ghaziabad-home-furnishing-store copy for bots. Hand-kept English copy of
// src/utils/ghaziabadStoreCopy.js's GHAZIABAD_COPY_EN and WALK_IN_OPEN
// (render.js can't import client ESM); scripts/render-ghaziabad-store.test.mjs
// fails if either differs (audit 2026-11-23, GZ-01/02/03/05). When the shop
// reopens to walk-ins, flip BOTH switches.
const GHAZIABAD_WALK_IN_OPEN = false;

const GHAZIABAD_COPY_EN = {
  heading: "Home Furnishing Store in Ghaziabad",
  tagline: "Shop online from home, from your nearby local store",
  subTagline: "The same trusted quality from our shop — now online, only at mittalcollections.com",
  intro:
    "Mittal Collections is based in Sector 3, Vasundhara, Ghaziabad — a home furnishing store offering bedsheets, curtains, towels, cushions and doormats, with delivery within 24 hours in selected Ghaziabad PIN codes.",
  bullets: [
    ["Trusted by Ghaziabad families since 2021."],
    [
      "Returns are available on eligible products. Please check our ",
      { text: "Returns Policy", path: "/policies/returns" },
      " for product-wise eligibility and details.",
    ],
    ["From Vasundhara to Vaishali, Indirapuram to Kaushambi — fast local delivery, right to your doorstep."],
    ["Quality home furnishing, fair prices, and the same trust as our physical store — only at mittalcollections.com."],
  ],
  visit: {
    heading: "Visit Us",
    address: "Near Vanasthali Public School, Sector 3, Vasundhara, Ghaziabad, Uttar Pradesh 201012",
    walkInNote: "Currently order online or call ahead — not accepting walk-ins at the moment.",
  },
  call: { heading: "Call Us" },
  delivery: {
    heading: "Local Delivery",
    text: "Delivery within 24 hours is available in selected Ghaziabad PIN codes in these areas, subject to product availability and order confirmation (orders confirmed later in the day may be delivered the following day):",
  },
  categoriesHeading: "Shop by Category",
  questions: {
    heading: "Questions before you order?",
    text: "We're happy to help with sizing, fabric care or bulk orders.",
    cta: { text: "Get in touch", path: "/contact" },
  },
};

// Static pages whose title/description never depend on data — a plain
// copy of each page's own <Seo title=... description=... /> call (see
// About.jsx, Contact.jsx, Rewards.jsx, etc.), kept in sync by hand since
// this serverless function doesn't share a bundle with client/src. None
// of these were reachable through vercel.json's bot `has` rewrites before
// (only /product, /category and /articles were), so a crawler hitting
// any of them got the plain SPA shell — which, worse, carries the
// homepage's own static title/description baked into index.html, so
// Search Console and WhatsApp/Facebook previews showed the HOMEPAGE's
// title for e.g. a shared /gifting or /rewards link instead of the
// page's own.
const STATIC_PAGES = {
  "/about": {
    // Kept in sync with About.jsx's <Seo> call by hand (see this file's
    // header comment) -- this entry previously still held the ORIGINAL
    // generic copy from before a past round replaced it client-side
    // after Search Console showed 0% CTR at a decent position despite
    // real impressions. Bots never saw the fix because they're routed
    // here, never to the real React app.
    title: "About Us — Why Mittal Collections | Home Furnishing",
    description:
      "Mittal Collections: a focused range of bedsheets, towels, curtains and cushions chosen for real material quality, not sheer catalog size. Delivery to eligible UP PIN codes, returns on eligible products, 24-hour delivery in selected Ghaziabad PIN codes.",
    breadcrumb: "About",
  },
  "/contact": {
    title: "Contact Us",
    description:
      "Get in touch with Mittal Collections for order support, returns, bulk orders or general questions about our home furnishing products.",
    breadcrumb: "Contact Us",
  },
  "/business": {
    title: "Take Your Business Online",
    description:
      "Start selling online. Get an e-commerce website for your small business or register interest in selling on Mittal Collections. Serving businesses across India.",
    breadcrumb: "For Businesses",
  },
  "/business/website-development": {
    title: "E-Commerce Website Development India",
    description:
      "Get an online store built for your small business in India. Share your products and requirements and get a website development quote.",
    breadcrumb: "Website Development",
  },
  "/business/sell-with-us": {
    title: "Sell Products Online - Seller Interest",
    description:
      "Have products to sell? Register your interest in selling on the upcoming Mittal Collections marketplace. We are currently collecting enquiries only.",
    breadcrumb: "Sell With Us",
  },
  "/business/how-it-works": {
    title: "How It Works - Online Business Solutions",
    description:
      "How Mittal Collections helps small businesses in India get online: send an enquiry, discuss your requirements and get a quote.",
    breadcrumb: "How It Works",
  },
  "/business/contact": {
    title: "Business Enquiry - Online Store Help",
    description:
      "Send an enquiry about an e-commerce website for your business or selling on Mittal Collections. Serving businesses across India.",
    breadcrumb: "Contact",
  },
  "/ghaziabad-home-furnishing-store": {
    title: "Home Furnishing Store in Ghaziabad — Mittal Collections",
    description:
      "Mittal Collections is a home furnishing store in Sector 3, Vasundhara, Ghaziabad, near Vanasthali Public School — bedsheets, curtains, towels & more, with delivery within 24 hours in selected Ghaziabad PIN codes (Vasundhara, Vaishali, Indirapuram and nearby).",
    breadcrumb: "Home Furnishing Store in Ghaziabad",
  },
  "/rewards": {
    title: "Rewards Program — Earn While You Shop",
    description:
      "How Mittal Collections' rewards program works: welcome offer, loyalty points, referrals and review bonuses.",
    breadcrumb: "Rewards",
  },
  "/trending": {
    title: "Top Trending Home Furnishing Products",
    description:
      "Handpicked by our team - the home furnishing pieces everyone's loving right now at Mittal Collections, organised by category.",
    breadcrumb: "Top Trending",
  },
  "/clearance-sale": {
    title: "Clearance Sale — Home Furnishing Deals",
    description:
      "Clearance home furnishing items at Mittal Collections. Discounts are shown only against the MRP printed on the product, while limited stock lasts.",
    breadcrumb: "Clearance Sale",
  },
  "/new-arrivals": {
    title: "New Arrivals — Home Furnishing",
    description:
      "The newest home furnishing pieces at Mittal Collections, organised by category - bedsheets, cushion covers, doormats and more.",
    breadcrumb: "New Arrivals",
  },
  "/hi/new-arrivals": {
    title: "नए प्रोडक्ट्स — होम फर्निशिंग",
    description:
      "Mittal Collections के सबसे नए होम फर्निशिंग प्रोडक्ट्स, कैटेगरी के अनुसार - बेडशीट, पर्दे, कम्फर्टर और भी बहुत कुछ।",
    breadcrumb: "नए प्रोडक्ट्स",
    lang: "hi",
  },
  "/gifting": {
    // Kept in sync with GiftingPage.jsx's SEO_DESCRIPTION and <h1> by
    // hand (checked by scripts/render-gifting.test.mjs). Title stays as
    // it was -- the page is indexed under it -- only the heading moved
    // to the visible page's wording. Packaging claim is owner-confirmed
    // for every gifting-tagged product (2026-11-16).
    title: "Gifting — Home Furnishing Gift Ideas",
    h1: "Home Furnishing Gifts for Every Occasion",
    description:
      "Ready-to-gift home furnishing picks — every item ships in gift-box or book-fold packaging, so no separate wrapping is needed. For housewarmings, weddings and festive occasions.",
    breadcrumb: "Gifting",
  },
  "/curtain-size-calculator": {
    // Kept in sync with CurtainSizeCalculator.jsx's <Seo> -- see that
    // file's comment (a real "calculate curtain size" Search Console
    // query landing this page at position 83 despite solid on-page
    // content, 2026-09-25).
    title: "Calculate Curtain Size & Rod Length",
    description:
      "Calculate your curtain size, rod length and fabric width free — enter your window measurements and get the exact size to buy, plus a size chart.",
    breadcrumb: "Curtain Size Calculator",
    // The generic STATIC_PAGES branch below only ever emits a
    // BreadcrumbList -- CurtainSizeCalculator.jsx's own client-side
    // <Seo jsonLd> additionally builds a WebApplication + FAQPage block
    // (real visitors see it), but bots are always routed here instead
    // of the real SPA (see this file's header comment) and never got a
    // mirrored copy, so Googlebot saw neither block. FAQ text comes from
    // CURTAIN_FAQS_EN above (also shown as page text in the bot body).
    extraJsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: "Curtain Size Calculator",
        applicationCategory: "UtilitiesApplication",
        description:
          "Free tool to calculate the curtain size, rod length and fabric width you need based on your window measurements.",
        url: `${SITE_URL}/curtain-size-calculator`,
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: CURTAIN_FAQS_EN.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  },
  "/articles": {
    title: "Guides & Ideas",
    description:
      "Home furnishing guides, buying tips and styling ideas from Mittal Collections — bedsheets, curtains, towels and more.",
    breadcrumb: "Guides & Ideas",
    lang: "en",
  },
  "/hi/articles": {
    title: "गाइड और आइडिया",
    description:
      "मित्तल कलेक्शंस से घर की साज-सज्जा की गाइड, खरीदारी के सुझाव और सजावट के आइडिया — चादर, पर्दे, तौलिए और भी बहुत कुछ।",
    breadcrumb: "गाइड और आइडिया",
    lang: "hi",
  },
};

// Mirrors client/src/utils/breadcrumbJsonLd.js — kept as its own plain copy
// here since this serverless function doesn't share a bundle with client/src.
const buildBreadcrumbJsonLd = (items) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((item, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: item.name,
    ...(item.path && { item: `${SITE_URL}${item.path}` }),
  })),
});

// `query` carries the page's own query string (Vercel passes it through
// the rewrite); only ?size= on product pages is used.
// CS Geetika Mittal profile site (/cs-geetika-mittal) -- a separate person's
// site hosted under this domain, NOT shop content. Hand-kept mirror of
// client/src/cs-geetika/content.js (this function can't import from src/);
// scripts/render-cs-geetika.test.mjs deep-equals the two so they can't drift.
// While PRACTICE_SERVICES_ENABLED is false there, /services 301s to the base
// page (update that branch in buildMeta when the flag is flipped).
const CS_GEETIKA_COPY = {
  basePath: "/cs-geetika-mittal",
  name: "CS Geetika Mittal",
  designation: "Associate Member, ICSI (ACS)",
  tagline: "Company law and corporate compliance professional.",
  membership: "",
  city: "Ghaziabad, Uttar Pradesh, India",
  email: "geetikacs.jindal@gmail.com",
  phone: "919971678662",
  phoneDisplay: "+91 99716 78662",
  qualifications: [{ title: "Bachelor of Commerce (B.Com)", detail: "" }],
  interests: ["Company law", "Corporate compliance"],
  about: [
    "Geetika Mittal is an Associate Member of the Institute of Company Secretaries of India (ICSI), with a professional focus on company law and corporate compliance.",
    "This website is her individual professional profile.",
  ],
  seo: {
    title: "CS Geetika Mittal | Associate Member, ICSI (ACS)",
    description:
      "CS Geetika Mittal, Associate Member, ICSI (ACS). Individual professional profile focused on company law and corporate compliance.",
  },
  contactSeo: {
    title: "Contact | CS Geetika Mittal, Associate Member, ICSI (ACS)",
    description:
      "Contact CS Geetika Mittal, Associate Member, ICSI (ACS), Ghaziabad, Uttar Pradesh, India, by email, phone or WhatsApp.",
  },
  contactNote:
    "For general contact only. This website does not offer professional practice services.",
  disclaimerPage: {
    seo: {
      title: "Disclaimer | CS Geetika Mittal, Associate Member, ICSI (ACS)",
      description:
        "Disclaimer for the individual professional profile of CS Geetika Mittal, Associate Member, ICSI (ACS).",
    },
  bullets: [
    "Geetika Mittal is an Associate Member of the Institute of Company Secretaries of India (ICSI) (ACS).",
    "This website is an individual professional profile and does not represent a practising Company Secretary firm or offer professional practice services.",
    "It is not an official website of ICSI and is not affiliated with, approved by or endorsed by ICSI.",
    "The information here is general. It is not professional or legal advice.",
    "External links open other websites controlled by others. Listing a link is not an endorsement or a statement of affiliation.",
  ],
  },
  linksPage: {
    seo: {
      title: "Useful Links | CS Geetika Mittal, Associate Member, ICSI (ACS)",
      description:
        "Links to external websites of government departments, regulators, statutory bodies and professional organisations, shared for general information.",
    },
  notice:
    "The links provided on this page are to external websites of government departments, regulatory authorities, statutory bodies and professional organisations. They are shared solely for general information and convenience. This website is not affiliated with, sponsored by, or endorsed by these organisations. This website does not control or guarantee the accuracy, completeness or availability of information on external websites. Users should refer to the respective official websites for the latest information and applicable requirements.",
  groups: [
    {
      title: "Professional Institutes",
      links: [
        { name: "Institute of Company Secretaries of India (ICSI)", url: "https://www.icsi.edu/" },
        { name: "Institute of Chartered Accountants of India (ICAI)", url: "https://www.icai.org/" },
        { name: "Institute of Cost Accountants of India (ICMAI)", url: "https://icmai.in/" },
      ],
    },
    {
      title: "Corporate Affairs and Tribunals",
      links: [
        { name: "Ministry of Corporate Affairs (MCA)", url: "https://www.mca.gov.in/" },
        { name: "National Company Law Tribunal (NCLT)", url: "https://nclt.gov.in/" },
        { name: "National Company Law Appellate Tribunal (NCLAT)", url: "https://nclat.nic.in/" },
      ],
    },
    {
      title: "Insolvency and Bankruptcy",
      links: [{ name: "Insolvency and Bankruptcy Board of India (IBBI)", url: "https://ibbi.gov.in/" }],
    },
    {
      title: "Taxation",
      links: [
        { name: "GST Portal", url: "https://www.gst.gov.in/" },
        { name: "Income Tax Department", url: "https://www.incometax.gov.in/" },
        { name: "Central Board of Indirect Taxes and Customs (CBIC)", url: "https://www.cbic.gov.in/" },
      ],
    },
    {
      title: "Financial Regulators",
      links: [
        { name: "Securities and Exchange Board of India (SEBI)", url: "https://www.sebi.gov.in/" },
        { name: "Reserve Bank of India (RBI)", url: "https://www.rbi.org.in/" },
      ],
    },
    {
      title: "Competition and Intellectual Property",
      links: [
        { name: "Competition Commission of India (CCI)", url: "https://cci.gov.in/" },
        { name: "IP India", url: "https://ipindia.gov.in/" },
      ],
    },
    {
      title: "Labour and Social Security",
      links: [
        { name: "Employees' Provident Fund Organisation (EPFO)", url: "https://www.epfo.gov.in/" },
        { name: "Employees' State Insurance Corporation (ESIC)", url: "https://www.esic.gov.in/" },
        { name: "Ministry of Labour & Employment", url: "https://www.labour.gov.in/" },
      ],
    },
    {
      title: "Trade and MSME",
      links: [
        { name: "Directorate General of Foreign Trade (DGFT)", url: "https://www.dgft.gov.in/" },
        { name: "Udyam Registration", url: "https://udyamregistration.gov.in/" },
      ],
    },
  ],
  },
  ogImagePath: "/cs-geetika/og.png",
  icsiNotice:
    "It is not an official website of ICSI and is not affiliated with, approved by or endorsed by ICSI.",
  disclaimer:
    "This website is an individual professional profile. It is general information, not professional or legal advice, and does not offer or solicit professional practice services.",
};

function buildCsGeetikaMeta(parts) {
  const c = CS_GEETIKA_COPY;
  if (parts.length > 2) return null;
  const sub = parts[1];
  // Practice services are disabled: mirror the client redirect with a real 301.
  if (sub === "services") return { redirect: `${SITE_URL}${c.basePath}` };
  if (sub && sub !== "contact" && sub !== "disclaimer" && sub !== "links") return null;
  const isContact = sub === "contact";
  const isDisclaimer = sub === "disclaimer";
  const isLinks = sub === "links";
  const seo = isContact ? c.contactSeo : isDisclaimer ? c.disclaimerPage.seo : isLinks ? c.linksPage.seo : c.seo;
  const url = `${SITE_URL}${c.basePath}${sub ? `/${sub}` : ""}`;
  const personJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: c.name,
    jobTitle: c.designation,
    email: c.email,
    telephone: `+${c.phone}`,
    address: {
      "@type": "PostalAddress",
      addressLocality: "Ghaziabad",
      addressRegion: "Uttar Pradesh",
      addressCountry: "IN",
    },
    url: `${SITE_URL}${c.basePath}`,
    description: c.seo.description,
  };
  const aboutBody = `
      <h1>${escapeHtml(c.name)}</h1>
      <p>${escapeHtml(c.designation)}${c.membership ? ` · ${escapeHtml(c.membership)}` : ""} · ${escapeHtml(c.city)}</p>
      <p>${escapeHtml(c.tagline)}</p>
      ${c.about.map((t) => `<p>${escapeHtml(t)}</p>`).join("\n      ")}
      <h2>Qualifications</h2>
      <ul>${c.qualifications.map((q) => `<li>${escapeHtml(q.title)}${q.detail ? ` - ${escapeHtml(q.detail)}` : ""}</li>`).join("")}</ul>
      <h2>Professional membership</h2>
      <ul><li>${escapeHtml(c.designation)}</li></ul>
      <h2>Areas of focus</h2>
      <ul>${c.interests.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
      <h2>Useful Links</h2>
      <p>${escapeHtml(c.linksPage.seo.description)}</p>
      <p><a href="${escapeHtml(`${SITE_URL}${c.basePath}/links`)}">Useful Links</a></p>
      <h2>Contact</h2>
      <p>${escapeHtml(c.contactNote)}</p>
      <p>Email: <a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a></p>
      <p>Phone: <a href="tel:+${escapeHtml(c.phone)}">${escapeHtml(c.phoneDisplay)}</a></p>
      <p>WhatsApp: <a href="https://wa.me/${escapeHtml(c.phone)}">${escapeHtml(c.phoneDisplay)}</a></p>
      <p><a href="${escapeHtml(`${SITE_URL}${c.basePath}/contact`)}">Contact</a></p>
      <h2>Disclaimer</h2>
      <p>${escapeHtml(c.icsiNotice)}</p>
      <p><a href="${escapeHtml(`${SITE_URL}${c.basePath}/disclaimer`)}">Read Disclaimer</a></p>
      <p>${escapeHtml(c.disclaimer)}</p>
    `;
  const contactBody = `
      <h1>Contact</h1>
      <p>${escapeHtml(c.name)} · ${escapeHtml(c.designation)}</p>
      <p>Email: <a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a></p>
      <p>Phone: <a href="tel:+${escapeHtml(c.phone)}">${escapeHtml(c.phoneDisplay)}</a></p>
      <p>WhatsApp: <a href="https://wa.me/${escapeHtml(c.phone)}">${escapeHtml(c.phoneDisplay)}</a></p>
      <p>Location: ${escapeHtml(c.city)}</p>
      <p>${escapeHtml(c.contactNote)}</p>
      <p>${escapeHtml(c.disclaimer)}</p>
    `;
  const minimalPersonJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: c.name,
    jobTitle: c.designation,
    url: `${SITE_URL}${c.basePath}`,
    description: seo.description,
  };
  const linkHostOf = (u) => new URL(u).hostname.replace(/^www\./, "");
  const disclaimerBody = `
      <h1>Disclaimer</h1>
      <p>${escapeHtml(c.name)} · ${escapeHtml(c.designation)}</p>
      <ul>${c.disclaimerPage.bullets.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
    `;
  const linksBody = `
      <h1>Useful Links</h1>
      <p>${escapeHtml(c.name)} · ${escapeHtml(c.designation)}</p>
      <p>${escapeHtml(c.linksPage.notice)}</p>
      ${c.linksPage.groups
        .map(
          (g) => `<h2>${escapeHtml(g.title)}</h2>
      <ul>${g.links
        .map(
          (l) =>
            `<li><a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.name)}</a> (${escapeHtml(linkHostOf(l.url))})</li>`,
        )
        .join("")}</ul>`,
        )
        .join("\n      ")}
    `;
  return {
    title: seo.title,
    description: seo.description,
    image: `${SITE_URL}${c.ogImagePath}`,
    siteName: c.name,
    url,
    ogType: "website",
    // The legal pages carry no contact details (no email/phone/address) in their structured data.
    jsonLd: [isDisclaimer || isLinks ? minimalPersonJsonLd : personJsonLd],
    bodyHtml: isContact ? contactBody : isDisclaimer ? disclaimerBody : isLinks ? linksBody : aboutBody,
  };
}

const buildMeta = async (path, query = {}) => {
  const parts = path.split("/").filter(Boolean);

  if (parts[0] === "cs-geetika-mittal") return buildCsGeetikaMeta(parts);

  if (parts.length === 0 || (parts.length === 1 && parts[0] === "hi")) {
    // Homepage (English "/" and Hindi "/hi") — mirrors Home.jsx's <Seo>
    // call and HomeGoodsStore schema. A bare "/" is unreachable through
    // vercel.json's `rewrites` no matter the bot user-agent `has`
    // condition — Vercel serves the static index.html straight from its
    // filesystem/edge cache for an exact "/" match, ahead of `rewrites`
    // (/category and /articles don't have this problem since no static
    // file exists at those paths to collide with). /client/middleware.js
    // is what actually routes a bot's "/" request here now, since Edge
    // Middleware runs ahead of that static-file lookup — this branch is
    // what it lands on. "/hi" has no such static-file collision, so
    // vercel.json's own bot `has` rewrite (added alongside this) routes
    // it here directly, same as every other bot-prerendered route.
    //
    // "/hi" previously had no branch here at all (buildMeta fell through
    // to the generic 404) and no matching <Route> in AppRoutes.jsx either
    // — a real-browser visit to the bare Hindi homepage landed on the
    // client-side NotFound page (200, noindexed, "Page Not Found") while
    // Googlebot got a real 404 for the same URL. Found via a live-DOM
    // Playwright audit (2026-10-16), fixed here plus AppRoutes.jsx,
    // vercel.json and sitemap.js together.
    const isHindi = parts.length === 1;
    const [settingsData, categoriesData, subcategoriesData, rewardsData, trendingData, newArrivalsData] = await Promise.all([
      fetchJson(`${API_BASE}/api/settings`),
      fetchJson(`${API_BASE}/api/categories`),
      fetchJson(`${API_BASE}/api/subcategories`),
      safeFetchJson(`${API_BASE}/api/rewards/public`),
      safeFetchJson(`${API_BASE}/api/products/trending?limit=12`),
      safeFetchJson(`${API_BASE}/api/products/new-arrivals?limit=12`),
    ]);
    const settings = settingsData.settings || {};
    const homeCategories = categoriesData.success ? categoriesData.categories || [] : [];
    const homeSubcategories = subcategoriesData.success
      ? subcategoriesData.subcategories || []
      : [];
    const freeShippingThreshold = settings.freeShippingThreshold ?? 499;
    const codCharge = settings.codCharge ?? 50;
    const earnRate = rewardsData.success ? rewardsData.loyalty?.earnRate ?? 20 : 20;

    // Mirrors Faq.jsx's faqs array + faqJsonLd exactly (same questions,
    // same three dynamic values) -- that component's FAQPage schema was
    // never reaching Googlebot at all, since it only ever renders
    // client-side and bots are always routed here instead. English
    // only (no Hindi variant) -- same single-language choice every
    // other piece of this file's structured data already makes, there's
    // no reliable "which language" signal for a bot-served response the
    // way there is for a real visitor's own language setting.
    const faqJsonLd = {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Do you offer free shipping?",
          acceptedAnswer: {
            "@type": "Answer",
            text: `Yes! Orders above ₹${freeShippingThreshold} get free shipping. Below that, the delivery fee is small and gets lower the closer your order is to ₹${freeShippingThreshold}. Delivery is currently available only to eligible PIN codes in Uttar Pradesh.`,
          },
        },
        {
          "@type": "Question",
          name: "Is Cash on Delivery (COD) available?",
          acceptedAnswer: {
            "@type": "Answer",
            text: `Cash on Delivery (COD) may be available for eligible PIN codes.${codCharge > 0 ? ` A ₹${codCharge} COD charge applies to COD orders.` : ""}`,
          },
        },
        {
          "@type": "Question",
          name: "What is your return policy?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "You can return an unused product in its original packaging within 7 days of delivery. Once we receive and inspect the returned item, refunds for online payments are processed to the original payment method within 5–7 business days. For Cash on Delivery (COD) orders, our team will contact you to arrange the refund through UPI or bank transfer.",
          },
        },
        {
          "@type": "Question",
          name: "How long does delivery take?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Delivery is currently available only to eligible PIN codes in Uttar Pradesh, and delivery availability is confirmed after PIN code verification. Delivery within 24 hours in selected Ghaziabad PIN codes, subject to product availability and order confirmation. Orders confirmed later in the day may be delivered the following day. For other eligible PIN codes in Uttar Pradesh, orders are generally dispatched within 1–2 business days after order confirmation, subject to product availability. Outside Uttar Pradesh? Check your PIN code on any product page and ask us on WhatsApp. A WhatsApp enquiry does not confirm delivery.",
          },
        },
        {
          "@type": "Question",
          name: "Do you deliver outside Uttar Pradesh?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Not yet. Orders are currently accepted only for eligible Uttar Pradesh PIN codes. You can browse our collection from anywhere in India.",
          },
        },
        {
          "@type": "Question",
          name: "Do I earn rewards on my purchase?",
          acceptedAnswer: {
            "@type": "Answer",
            // Hand mirror of src/utils/loyaltyCopy.js earnCopy().faq.en
            // (render.js can't import client ESM); scripts/loyalty-copy.test.mjs
            // fails if they differ (RW-02, 2026-11-26).
            text: `Yes! You earn 1 loyalty point for every ₹${earnRate} of product value after discounts — delivery and COD charges don't count — and can redeem points on a future order.`,
          },
        },
        {
          "@type": "Question",
          name: "How can I get help before ordering?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Chat with us anytime on WhatsApp using the button at the bottom-left of the screen, or reach out from our Contact page.",
          },
        },
      ],
    };

    // Base fields unconditional, same reasoning as Home.jsx's
    // baseOrganizationJsonLd — never depends on settings.address, so a
    // bot never sees zero structured data on the homepage just because
    // that admin field is unset. sameAs added once settings resolve,
    // matching Home.jsx's organizationJsonLd exactly.
    const socialSameAs = [
      settings.facebook,
      settings.instagram,
      settings.twitter,
      settings.linkedin,
    ].filter(Boolean);
    const organizationJsonLd = {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      // Mirrors Home.jsx's baseOrganizationJsonLd -- icon-512.png is the
      // site's only real brand mark (a gold circular "M" monogram used
      // as the PWA icon).
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/icon-512.png`,
      },
      ...(socialSameAs.length > 0 && { sameAs: socialSameAs }),
    };
    const websiteJsonLd = {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      // Mirrors Home.jsx's websiteJsonLd — this was previously only
      // added client-side, so Googlebot (routed here for every request,
      // never reaching the real React app) never saw the Sitelinks
      // Searchbox markup at all.
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    };

    const localBusinessJsonLd = buildLocalBusinessJsonLd(settings, {
      // Same PIN code /contact and the Ghaziabad store page already pass
      // explicitly — the homepage's own call was the one place still
      // relying on settings.address's plain text (which happens to end
      // in the PIN but isn't parsed into a structured field), which
      // Google's Rich Results Test flags as a missing optional field on
      // the Organization/LocalBusiness address (2026-10-14).
      postalCode: "201012",
      includeAreaServed: true,
    });

    // Kept in sync with Home.jsx's <Seo title>/description (both
    // languages) — this is the version Googlebot actually sees (it's
    // always routed here, never to the real React app), so a mismatch
    // here is the real SEO bug, not the client-side one. Bare title must
    // stay short enough that appending " | SITE_NAME" doesn't push the
    // final <title> past Google's ~60-char truncation point.
    //
    // Brand first ("mittal collection" ranked ~2.6, not 1) and the three
    // categories the homepage actually ranks for. Already contains
    // SITE_NAME, so no " | SITE_NAME" suffix (same rule as Seo.jsx).
    // The h1 is a separate, visible heading -- HOME_H1 matches
    // Categories.jsx's h1 exactly.
    const homeTitle = isHindi
      ? "Mittal Collections: बेडशीट, कम्फर्टर और पर्दे ऑनलाइन"
      : "Mittal Collections: Bedsheets, Comforters & Curtains Online";
    const homeHeading = isHindi
      ? "बेडशीट, कम्फर्टर और पर्दे ऑनलाइन खरीदें"
      : "Shop Bedsheets, Comforters & Curtains Online";
    const homeDescription = isHindi
      ? "Mittal Collections पर बेडशीट, कम्फर्टर, कंबल और पर्दों का कलेक्शन देखें। योग्य प्रोडक्ट्स पर 7 दिनों के भीतर रिटर्न। उत्तर प्रदेश के योग्य PIN codes पर डिलीवरी; गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी।"
      : "Explore bedsheets, comforters, blankets and curtains online at Mittal Collections. 7-day returns on eligible products. Delivery to eligible Uttar Pradesh PIN codes; 24-hour delivery in selected Ghaziabad PIN codes.";
    const enHomeUrl = `${SITE_URL}/`;
    const hiHomeUrl = `${SITE_URL}/hi`;

    return {
      title: homeTitle,
      description: homeDescription,
      image: DEFAULT_IMAGE,
      url: isHindi ? hiHomeUrl : enHomeUrl,
      lang: isHindi ? "hi" : "en",
      alternateLangs: [
        { lang: "en", url: enHomeUrl },
        { lang: "hi", url: hiHomeUrl },
        { lang: "x-default", url: enHomeUrl },
      ],
      ogType: "website",
      jsonLd: [organizationJsonLd, websiteJsonLd, localBusinessJsonLd, faqJsonLd].filter(
        Boolean,
      ),
      bodyHtml: buildHomeBodyHtml(homeHeading, homeDescription, homeCategories, homeSubcategories, isHindi, {
        productSections: [
          { heading: isHindi ? "ट्रेंडिंग प्रोडक्ट्स" : "Top Trending", products: trendingData.success ? trendingData.products || [] : [] },
          { heading: isHindi ? "नए प्रोडक्ट्स" : "New Arrivals", products: newArrivalsData.success ? newArrivalsData.products || [] : [] },
        ],
        faqs: faqJsonLd.mainEntity,
      }),
    };
  }

  if (parts[0] === "product" && parts[1]) {
    return buildProductMeta({ productId: parts[1], productSlug: parts[2], isHindi: false, size: query.size });
  }

  // Hindi product pages. Same shared-function pattern as the category
  // branch above -- parts[0]="hi", parts[1]="product", parts[2]=id,
  // parts[3]=slug, one index over from the English shape -- rather than
  // a second hand-adjusted copy of this block.
  if (parts[0] === "hi" && parts[1] === "product" && parts[2]) {
    return buildProductMeta({ productId: parts[2], productSlug: parts[3], isHindi: true, size: query.size });
  }

  async function buildProductMeta({ productId, productSlug, isHindi, size }) {
    // Fetched together — none depend on each other, and ProductDetails.jsx
    // loads them independently too (questions/settings never block the
    // product itself from rendering). Reviews aren't fetched: they're no
    // longer put in the structured data (see the note at productJsonLd).
    const [data, settingsData, questionsData] = await Promise.all([
      fetchJson(`${API_BASE}/api/products/${productId}`),
      fetchJson(`${API_BASE}/api/settings`),
      safeFetchJson(`${API_BASE}/api/questions/product/${productId}`),
    ]);

    if (!data.success) return null;

    const p = data.product;

    // Same rule Articles/Categories already enforce: a /hi/ URL only
    // exists once there's a real Hindi name to serve there. Dormant
    // today (per the 2026-10-07 Hindi-specs backfill, all 155 products
    // have nameHi) but closes the gap for a future product added
    // without an immediate Hindi backfill.
    if (isHindi && !p.nameHi) {
      const enSlug = p.slug || productSlug || "";
      return { redirect: `${SITE_URL}${enSlug ? `/product/${p._id}/${enSlug}` : `/product/${p._id}`}` };
    }
    const settings = settingsData.settings || {};
    const plainDescription = stripHtml(isHindi ? p.descriptionHi || p.description : p.description);
    // Google's Product rich-result guidance wants multiple angles when
    // they exist, not just the main photo — mirrors ProductDetails.jsx's
    // productImages fallback (full gallery, or the single main image when
    // no gallery array is set).
    // .length ? ... : [DEFAULT_IMAGE] guards productJsonLd's `image` below
    // (schema.org requires a non-empty value there) for the edge case
    // where a product has neither `images` nor a singular `image` set --
    // both are schema-optional with an empty-string default.
    // Main photo (p.image) first -- it's what og:image and image[0] must
    // be, and what the client and the shopping feed use; images[] keeps
    // upload order, so on most products images[0] is a different photo.
    const galleryImagesRaw = (p.images?.length ? [p.image, ...p.images.filter((u) => u !== p.image)] : [p.image])
      .filter(Boolean)
      .map(imgUrl);
    const galleryImages = galleryImagesRaw.length ? galleryImagesRaw : [DEFAULT_IMAGE];
    const image = galleryImages[0];
    // Self-heal to the product's *current* slug rather than echoing back
    // whatever slug the request happened to use — otherwise a renamed
    // product's stale URL (still reachable, since only the id is looked
    // up) canonicalizes to itself instead of the real current URL, which
    // is exactly what produced Search Console's "Duplicate without
    // user-selected canonical" for these pages. Matches the client-side
    // productUrl() helper's own self-healing behaviour. Same currentSlug
    // (no separate slugHi) under either prefix -- matches productUrl()'s
    // own isHindi handling client-side.
    const currentSlug = p.slug || productSlug || "";
    const enCanonicalPath = currentSlug ? `/product/${p._id}/${currentSlug}` : `/product/${p._id}`;
    const hiCanonicalPath = `/hi${enCanonicalPath}`;
    const canonicalPath = isHindi ? hiCanonicalPath : enCanonicalPath;
    const url = `${SITE_URL}${canonicalPath}`;
    const categoryUrlPrefix = isHindi ? "/hi" : "";

    // Mirrors ProductDetails.jsx's breadcrumbItemsForSeo — a subcategory
    // segment used to be dropped here, giving bots a shorter breadcrumb
    // than the one the site itself defines for the same product.
    const breadcrumbItems = [
      { name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" },
      ...(p.category
        ? [
            {
              name: isHindi ? p.category.nameHi || p.category.name : p.category.name,
              path: `${categoryUrlPrefix}/category/${p.category.slug}`,
            },
          ]
        : []),
      ...(p.subcategories?.[0] && p.category
        ? [
            {
              name: isHindi
                ? p.subcategories[0].nameHi || p.subcategories[0].name
                : p.subcategories[0].name,
              path: `${categoryUrlPrefix}/category/${p.category.slug}/${p.subcategories[0].slug}`,
            },
          ]
        : []),
      { name: isHindi ? p.nameHi : p.name },
    ];

    // Mirrors ProductDetails.jsx's seoTitle — p.name already carries the
    // exact dimension by convention, so appending p.size duplicated it.
    const seoTitle = isHindi ? p.nameHi : p.name;

    // Mirrors ProductDetails.jsx's displayPrice/displayStock — a
    // variant product's flat p.price only mirrors variants[0], but flat
    // p.stock is the SUM of every variant (see Product.js). Bots see
    // the same default-selected variant a visitor would on first load,
    // so the offer must reflect THAT variant's own price/stock, not the
    // misleading summed stock. Same rule as ProductDetails.jsx: a ?size=
    // link (one per size in the Shopping feed) shows that size, so the
    // price matches the listing; otherwise the first size in stock, and
    // variants[0] only when every size is sold out. Picking variants[0]
    // regardless told bots (and the prepaint) "Out of Stock" at the
    // wrong price for a product a visitor could actually buy in another
    // size (deep bug sweep round 30).
    const defaultVariant =
      (typeof size === "string" && size && p.variants?.find((v) => v.size === size)) ||
      p.variants?.find((v) => v.stock > 0) ||
      p.variants?.[0];
    const offerPrice = defaultVariant ? defaultVariant.price : p.price;
    const offerStock = defaultVariant ? defaultVariant.stock : p.stock;

    // Mirrors ProductDetails.jsx's <Seo description> — shorter lead-in
    // than the old "Buy online, pan-India delivery (24hr in Ghaziabad)
    // - " (53 chars, ate a third of the 160-char budget before any
    // product-specific content got a chance to show). Price leads the
    // snippet now, not buried after it — live GSC data on this
    // catalog's lower-priced products (₹80-230 towels ranking well,
    // 0% CTR) pointed at price-sensitive shoppers not getting enough of
    // a hook to click.
    // Only the local Ghaziabad delivery promise — delivery is limited to
    // eligible Uttar Pradesh PIN codes, so no nationwide claim.
    const description = isHindi
      ? plainDescription
        ? truncateAtWordBoundary(`₹${offerPrice}। गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी। ${plainDescription}`)
        : truncateAtWordBoundary(`₹${offerPrice} — ${p.nameHi}, गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी`)
      : p.description
        ? truncateAtWordBoundary(`₹${offerPrice}. 24-hour delivery in selected Ghaziabad PIN codes. ${plainDescription}`)
        : truncateAtWordBoundary(`₹${offerPrice} — ${p.name}, 24-hour delivery in selected Ghaziabad PIN codes`);

    // Mirrors ProductDetails.jsx's effectiveReturnDaysForSeo — the return
    // window shown directly on the listing, built from the same
    // settings/return-policy data the checkout page already uses.
    // There is deliberately no shippingDetails: a country-level "IN"
    // destination would advertise delivery to all of India, while orders
    // are limited to eligible Uttar Pradesh PIN codes. Merchant Center's own
    // shipping settings are managed separately (not from this code) and
    // still need the owner's review to match the UP-only delivery area.
    const effectiveReturnDays = p.returnPeriodDays || settings.defaultReturnPeriodDays;

    const questions = questionsData.success ? questionsData.questions || [] : [];

    const productJsonLd = {
      "@context": "https://schema.org",
      "@type": "Product",
      // Matches the page's own visible language -- structured data
      // disagreeing with what's actually on the page is the same class
      // of issue the brand-hardcoding fix addressed earlier.
      name: isHindi ? p.nameHi : p.name,
      description: plainDescription,
      image: galleryImages,
      // The product's own Mongo _id -- already the unique identifier used
      // everywhere else (product URLs, the Merchant Center/Meta feed's
      // <g:id> in feedController.js) -- NOT generateProductNumber
      // (costCipher.js), which deliberately encodes purchase price and
      // purchase date for the admin's own shelf-label decode tool. Using
      // that here would have published every product's cost price in
      // Google's own structured data.
      sku: p._id,
      // Falls back to SITE_NAME only when the product genuinely has no
      // brand set (81/155 today) -- this used to be hardcoded to
      // SITE_NAME unconditionally, silently overwriting the real p.brand
      // for every branded product (74/155) even though that same value
      // is correctly shown in the page's own visible "Brand: ..." line
      // just below. A structured-data/visible-content mismatch like
      // that is exactly what Google's guidelines flag, and a real
      // Merchant Center risk for anything actually branded.
      brand: { "@type": "Brand", name: p.brand || SITE_NAME },
      // Shared by every Offer below (single or per-variant) -- return
      // terms don't vary by size, only price/availability do.
      ...(() => {
        const sharedOfferTerms = {
          hasMerchantReturnPolicy: p.isReturnable
            ? {
                "@type": "MerchantReturnPolicy",
                applicableCountry: "IN",
                returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
                merchantReturnDays: effectiveReturnDays,
                returnFees: "https://schema.org/FreeReturn",
                // Flagged by Search Console (2026-10-03, "Merchant listings
                // structured data issues") as a missing recommended field.
                // ReturnByMail matches how a return actually happens here --
                // a courier pickup/return shipment, not a customer walking
                // into the Ghaziabad shop with the item.
                returnMethod: "https://schema.org/ReturnByMail",
              }
            : {
                "@type": "MerchantReturnPolicy",
                applicableCountry: "IN",
                returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
              },
        };

        // Sized products (curtains etc.) used to report only
        // variants[0]'s price/stock here, same as the page's own
        // default-selected display -- but unlike the visible page (where
        // a visitor can click another size), Google only ever sees this
        // one static snapshot. If variants[0] sells out while a 9x4 ft
        // size is still in stock, Google kept being told OutOfStock for
        // an item that was actually purchasable -- a real Merchant
        // Center risk, confirmed live on multiple curtain products (SEO/
        // conversion audit, 2026-10-20). An array of Offers, one per
        // variant, is a standard, Rich-Results-Test-valid way to
        // represent several purchasable options at the same URL without
        // a larger ProductGroup/hasVariant rearchitecture.
        if (p.variants?.length > 1) {
          return {
            offers: p.variants.map((variant) => ({
              "@type": "Offer",
              priceCurrency: "INR",
              price: variant.price,
              availability:
                variant.stock > 0
                  ? "https://schema.org/InStock"
                  : "https://schema.org/OutOfStock",
              url: `${url}?size=${encodeURIComponent(variant.size)}`,
              sku: `${p._id}-${variant.size}`,
              name: `${isHindi ? p.nameHi : p.name} - ${variant.size}`,
              ...sharedOfferTerms,
            })),
          };
        }

        return {
          offers: {
            "@type": "Offer",
            priceCurrency: "INR",
            price: offerPrice,
            availability:
              offerStock > 0
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
            url,
            ...sharedOfferTerms,
          },
        };
      })(),
      // No review structured data (aggregateRating / review) on purpose:
      // every published review earns loyalty points, and Google's review
      // snippet guidelines discourage marking up incentivised reviews.
      // Reviews are still shown on the page itself. Owner decision
      // 2026-11-15 (option D).
    };

    // Standalone VideoObject, not nested in productJsonLd — `video` isn't
    // a valid schema.org property on Product (see ProductDetails.jsx's
    // own comment on this, a self-caught bug from an earlier round).
    const videoJsonLd = (p.videos || []).map((videoUrl) => ({
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: isHindi ? p.nameHi : p.name,
      description: plainDescription,
      thumbnailUrl: image,
      contentUrl: videoUrl,
      uploadDate: p.createdAt,
    }));

    const faqJsonLd = questions.length > 0 && {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: questions.map((q) => ({
        "@type": "Question",
        name: q.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: q.answer,
        },
      })),
    };

    // Only advertised once a real Hindi name exists -- same rule the
    // nameHi gate above already enforces for actually serving the /hi/
    // page, so this is always true by the time this return is reached.
    const alternateLangs = p.nameHi
      ? [
          { lang: "en", url: `${SITE_URL}${enCanonicalPath}` },
          { lang: "hi", url: `${SITE_URL}${hiCanonicalPath}` },
          { lang: "x-default", url: `${SITE_URL}${enCanonicalPath}` },
        ]
      : undefined;

    // Related products -- a product page was otherwise a dead end beyond
    // one breadcrumb link for a non-JS crawler. ProductDetails.jsx
    // already builds this same same-category list client-side via this
    // exact endpoint, but bots never run that JS (SEO/conversion audit,
    // 2026-10-20). safeFetchJson never throws, so a failure here just
    // means an empty related-products section, never a broken page.
    // The category's buying guides come alongside, same never-throws
    // fetch: a failure or an empty list just leaves the section out.
    const [relatedProductsData, guidesData] = p.category
      ? await Promise.all([
          safeFetchJson(`${API_BASE}/api/products?category=${p.category._id}`),
          safeFetchJson(`${API_BASE}/api/articles?category=${encodeURIComponent(p.category._id)}`),
        ])
      : [null, null];
    const relatedProducts = (relatedProductsData?.products || [])
      .filter((rp) => rp._id !== p._id)
      .slice(0, 10);
    const buyingGuides = rankGuidesForProduct(guidesData?.success ? guidesData.articles : [], p.name, p.category?._id);

    return {
      title: `${seoTitle} | ${SITE_NAME}`,
      description,
      image,
      url,
      ogType: "product",
      lang: isHindi ? "hi" : "en",
      alternateLangs,
      jsonLd: [
        productJsonLd,
        buildBreadcrumbJsonLd(breadcrumbItems),
        faqJsonLd,
        ...videoJsonLd,
      ].filter(Boolean),
      bodyHtml: buildProductBodyHtml(
        p,
        plainDescription,
        offerPrice,
        offerStock,
        breadcrumbItems,
        galleryImages,
        isHindi,
        relatedProducts,
        buyingGuides,
      ),
      // Real-user-only fields (bots never run JS, so these are wasted
      // bytes for them, but injectMeta writes them unconditionally since
      // it has no reliable way to tell a bot request from a real one at
      // this point -- the vercel.json rewrite that reaches this function
      // no longer gates on user-agent for product pages, see that file).
      // preloadData lets client/src/services/productService.js's
      // getProductById skip its own redundant fetch on first load --
      // this function already did that exact fetch above. prepaintHtml
      // paints the real hero image before React/JS has even executed,
      // same technique as the homepage hero (see buildProductPrepaintHtml).
      preloadData: p,
      preloadKey: "__PRELOADED_PRODUCT__",
      prepaintHtml: buildProductPrepaintHtml(image),
    };
  }

  if (parts[0] === "category" && parts[1]) {
    return buildCategoryMeta({ categorySlug: parts[1], subcategorySlug: parts[2], isHindi: false });
  }

  // Hindi category/subcategory pages. Deliberately calls the SAME shared
  // builder with isHindi:true rather than re-reading parts[] with its own
  // offsets here -- the English branch above is parts[1]=categorySlug,
  // parts[2]=subcategorySlug, but under the "hi" prefix everything shifts
  // one index over (parts[0]="hi", parts[1]="category", parts[2]=
  // categorySlug, parts[3]=subcategorySlug). A second copy of this block
  // naively adapted from the English one would be exactly the kind of
  // subtle, easy-to-miss bug this comment exists to prevent -- confirmed
  // against the product branch's own near-miss of this same category of
  // mistake during this same round of work.
  if (parts[0] === "hi" && parts[1] === "category" && parts[2]) {
    return buildCategoryMeta({ categorySlug: parts[2], subcategorySlug: parts[3], isHindi: true });
  }

  // Customer feedback form and its notice: a title for link previews (the
  // link is shared on WhatsApp), never indexed. Before the generic policy
  // branch, because the notice is not an admin page.
  const feedbackTitle = {
    "/review": "Share your feedback",
    "/hi/review": "अपना फ़ीडबैक दें",
    "/policies/review-privacy-notice": "Review Privacy Notice",
  }[path];
  if (feedbackTitle) {
    return {
      title: withBrandSuffix(feedbackTitle),
      description: "",
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: path.startsWith("/hi/") ? "hi" : "en",
      noindex: true,
    };
  }

  if (parts[0] === "policies" && parts[1]) {
    const data = await fetchJson(`${API_BASE}/api/pages/${parts[1]}`);

    if (!data.success || !data.page) return null;

    const page = data.page;
    const url = `${SITE_URL}/policies/${parts[1]}`;
    const breadcrumbItems = [{ name: "Home", path: "/" }, { name: page.title }];

    return {
      title: page.title,
      // Was slicing the raw, unstripped HTML (page.content) straight into
      // the meta description -- a policy page starting with so much as a
      // leading <p> showed a literal "<p>" in the search snippet. Found
      // while adding real body content below (2026-10-02).
      description: truncateAtWordBoundary(stripHtml(page.content) || page.title),
      image: DEFAULT_IMAGE,
      url,
      ogType: "website",
      jsonLd: buildBreadcrumbJsonLd(breadcrumbItems),
      bodyHtml: buildRichContentBodyHtml(breadcrumbItems, page.title, page.content),
    };
  }

  if (path === "/contact") {
    // Contact.jsx's client-side render carries a HomeGoodsStore/@id
    // sameAs-homepage JSON-LD block (added after an earlier audit found
    // this page's own address/phone data was fetched and displayed but
    // never structured) -- this STATIC_PAGES entry never got that same
    // treatment, so a bot hitting /contact (routed here, never to the
    // real React app) saw only a breadcrumb, no business schema at all.
    const staticPage = STATIC_PAGES["/contact"];
    const settingsData = await fetchJson(`${API_BASE}/api/settings`);
    const settings = settingsData.settings || {};

    const localBusinessJsonLd = buildLocalBusinessJsonLd(settings, {
      postalCode: "201012",
    });

    const contactBreadcrumbItems = [{ name: "Home", path: "/" }, { name: staticPage.breadcrumb }];
    // A bit richer than buildSimpleBodyHtml's single paragraph -- the
    // real address/phone are genuinely useful local-SEO content, not
    // just filler, and settings.address is already fetched for the
    // JSON-LD above anyway.
    const contactBodyHtml = `
      <nav aria-label="breadcrumb">${buildBreadcrumbHtml(contactBreadcrumbItems)}</nav>
      <h1>${escapeHtml(staticPage.title)}</h1>
      <p>${escapeHtml(staticPage.description)}</p>
      ${settings.address ? `<p>${escapeHtml(settings.address)}</p>` : ""}
      ${settings.phone ? `<p>Phone: ${escapeHtml(settings.phone)}</p>` : ""}
      ${settings.email ? `<p>Email: ${escapeHtml(settings.email)}</p>` : ""}
    `;

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      jsonLd: [
        buildBreadcrumbJsonLd(contactBreadcrumbItems),
        localBusinessJsonLd,
      ].filter(Boolean),
      bodyHtml: contactBodyHtml,
    };
  }

  if (path === "/ghaziabad-home-furnishing-store") {
    // Mirrors GhaziabadStore.jsx's localBusinessJsonLd exactly -- a
    // dedicated local-SEO landing page, unconditional (not gated on
    // settings.address like Home.jsx/Contact.jsx's blocks) since the
    // landmark-based address here is hardcoded content, not admin data.
    const staticPage = STATIC_PAGES["/ghaziabad-home-furnishing-store"];
    // Categories are secondary content: if that call fails the page still
    // renders (200) without the Shop by Category block, like the visitor's.
    const [settingsData, categoriesData] = await Promise.all([
      fetchJson(`${API_BASE}/api/settings`),
      safeFetchJson(`${API_BASE}/api/categories`),
    ]);
    const settings = settingsData.settings || {};
    const ghaziabadCategories = categoriesData.success ? categoriesData.categories || [] : [];

    const localBusinessJsonLd = buildLocalBusinessJsonLd(settings, {
      streetAddress: "Near Vanasthali Public School, Sector 3, Vasundhara",
      postalCode: "201012",
      includeAreaServed: true,
    });

    const ghaziabadBreadcrumbItems = [{ name: "Home", path: "/" }, { name: staticPage.breadcrumb }];
    // GZ-01 (2026-11-23): the visitor's sections, not just title +
    // description + address (bot body was 120 words with one link).
    const ghaziabadBodyHtml = buildGhaziabadBodyHtml({
      breadcrumbItems: ghaziabadBreadcrumbItems,
      walkInOpen: GHAZIABAD_WALK_IN_OPEN,
      phone: settings.phone,
      categories: ghaziabadCategories,
    });

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      jsonLd: [localBusinessJsonLd, buildBreadcrumbJsonLd(ghaziabadBreadcrumbItems)],
      bodyHtml: ghaziabadBodyHtml,
    };
  }

  if (path === "/articles" || path === "/hi/articles") {
    // Pulled out of the generic STATIC_PAGES branch below (same move
    // already made for /contact and /ghaziabad-home-furnishing-store
    // above) -- this is a real listing of 24 published articles, not a
    // static page with nothing else to say, and needs the real <ul> of
    // links a bot can follow (see buildArticleListBodyHtml's comment --
    // a live GSC check, 2026-10-09, confirmed the old thin body was
    // exactly why this page was "Crawled - currently not indexed").
    const isHindi = path === "/hi/articles";
    const staticPage = STATIC_PAGES[path];
    const staticBreadcrumbItems = [{ name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" }, { name: staticPage.breadcrumb }];

    const articlesData = await fetchJson(`${API_BASE}/api/articles`);
    // Same rule Articles.jsx already applies client-side: a Hindi listing
    // only shows articles that actually have Hindi content.
    const articles = (articlesData.articles || []).filter((a) => !isHindi || a.titleHi);

    // Matches Articles.jsx's real on-page intro exactly (not the meta
    // description duplicated as body copy, which is what the old
    // STATIC_PAGES-driven body did).
    const intro = isHindi
      ? "सही घरेलू साज-सज्जा चुनने में मदद करने वाली खरीदारी गाइड और स्टाइलिंग टिप्स।"
      : "Buying guides and styling tips to help you choose the right home furnishing.";

    // "/articles" and "/hi/articles" are the one real URL pair among
    // STATIC_PAGES (every other entry here has no Hindi counterpart at
    // all) -- individual article pages already declare this correctly
    // (see parts[0] === "articles" below); the listing pages never did,
    // so bots saw zero declared relationship between the two despite
    // the per-article pages getting it right.
    const articleListingAlternates = [
      { lang: "en", url: `${SITE_URL}/articles` },
      { lang: "hi", url: `${SITE_URL}/hi/articles` },
      { lang: "x-default", url: `${SITE_URL}/articles` },
    ];

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: staticPage.lang,
      alternateLangs: articleListingAlternates,
      jsonLd: buildBreadcrumbJsonLd(staticBreadcrumbItems),
      bodyHtml: buildArticleListBodyHtml(staticBreadcrumbItems, staticPage.title, intro, articles, isHindi),
    };
  }

  if (path === "/new-arrivals" || path === "/hi/new-arrivals") {
    // The generic STATIC_PAGES output below, plus the language pair --
    // NewArrivalsPage.jsx serves both URLs and declares the same hreflang.
    const isHindi = path === "/hi/new-arrivals";
    const staticPage = STATIC_PAGES[path];
    const staticBreadcrumbItems = [{ name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" }, { name: staticPage.breadcrumb }];

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: staticPage.lang,
      alternateLangs: [
        { lang: "en", url: `${SITE_URL}/new-arrivals` },
        { lang: "hi", url: `${SITE_URL}/hi/new-arrivals` },
        { lang: "x-default", url: `${SITE_URL}/new-arrivals` },
      ],
      jsonLd: [buildBreadcrumbJsonLd(staticBreadcrumbItems)],
      bodyHtml: buildSimpleBodyHtml(staticBreadcrumbItems, staticPage.title, staticPage.description),
    };
  }

  if (path === BULK_PATH || path === `/hi${BULK_PATH}`) {
    const isHindi = path.startsWith("/hi/");
    const i = isHindi ? 1 : 0;
    const breadcrumbItems = [{ name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" }, { name: BULK_NAME[i] }];
    // Same number source as the page. A settings failure must not cost crawlers the whole page.
    const settingsData = await fetchJson(`${API_BASE}/api/settings`).catch(() => null);

    return {
      title: withBrandSuffix(BULK_TITLE[i]),
      description: BULK_DESCRIPTION[i],
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: isHindi ? "hi" : "en",
      alternateLangs: [
        { lang: "en", url: `${SITE_URL}${BULK_PATH}` },
        { lang: "hi", url: `${SITE_URL}/hi${BULK_PATH}` },
        { lang: "x-default", url: `${SITE_URL}${BULK_PATH}` },
      ],
      jsonLd: [buildBreadcrumbJsonLd(breadcrumbItems)],
      bodyHtml: buildBulkOrdersBodyHtml(isHindi, breadcrumbItems, settingsData?.settings?.phone),
    };
  }

  if (path === "/trending") {
    // A visitor sees up to 5 category sections x 8 products (TrendingPage.jsx,
    // PAGE_SIZE 8) with a "View All" link per category; the generic
    // STATIC_PAGES body gave a bot breadcrumb + h1 + one line, 0 product or
    // category links (live check 2026-11-16). Same sections and order as the
    // visitor's page, first 8 per section. If the API is down the page still
    // renders the old simple body instead of failing.
    const staticPage = STATIC_PAGES[path];
    const staticBreadcrumbItems = [{ name: "Home", path: "/" }, { name: staticPage.breadcrumb }];
    const trendingData = await safeFetchJson(`${API_BASE}/api/products/trending-by-category?limit=8`);
    const sections = trendingData.success
      ? (trendingData.sections || []).filter((s) => s.category?.slug && s.products?.length)
      : [];

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: staticPage.lang,
      jsonLd: [buildBreadcrumbJsonLd(staticBreadcrumbItems), buildTrendingItemListJsonLd(sections)].filter(Boolean),
      bodyHtml: sections.length
        ? buildTrendingBodyHtml(staticBreadcrumbItems, staticPage.title, staticPage.description, sections)
        : buildSimpleBodyHtml(staticBreadcrumbItems, staticPage.title, staticPage.description),
    };
  }

  if (path === "/gifting") {
    // A visitor sees one section per category, first 8 products each
    // (GiftingPage.jsx fetches 40 per category, newest first, and shows
    // PAGE_SIZE 8 -- the same first 8 this limit returns), each with a
    // "View All" link, then the gifting guide. The generic STATIC_PAGES
    // body gave a bot breadcrumb + h1 + one line and 0 product links
    // (live check 2026-11-16). API down -> no sections, guide only, still
    // 200 (the visitor's page shows the guide in that case too).
    const staticPage = STATIC_PAGES[path];
    const staticBreadcrumbItems = [{ name: "Home", path: "/" }, { name: staticPage.breadcrumb }];
    const giftingData = await safeFetchJson(`${API_BASE}/api/products/gifting?limit=8`);
    const sections = giftingData.success
      ? (giftingData.sections || []).filter((s) => s.category?.slug && s.products?.length)
      : [];

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: staticPage.lang,
      jsonLd: [buildBreadcrumbJsonLd(staticBreadcrumbItems), buildGiftingItemListJsonLd(sections)].filter(Boolean),
      bodyHtml: buildGiftingBodyHtml(staticBreadcrumbItems, staticPage.h1 || staticPage.title, staticPage.description, sections),
    };
  }

  if (path === "/curtain-size-calculator") {
    // The generic STATIC_PAGES output, but with the page's real visible
    // sections instead of breadcrumb + h1 + one line (39 words, live check
    // 2026-11-22, CS-04). h1 = the visitor's h1; <title> unchanged.
    const staticPage = STATIC_PAGES[path];
    const staticBreadcrumbItems = [{ name: "Home", path: "/" }, { name: staticPage.breadcrumb }];

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: staticPage.lang,
      jsonLd: [buildBreadcrumbJsonLd(staticBreadcrumbItems), ...(staticPage.extraJsonLd || [])],
      bodyHtml: buildCurtainCalculatorBodyHtml(staticBreadcrumbItems),
    };
  }

  if (path === "/it-services" || path === "/hi/it-services") {
    const isHindi = path.startsWith("/hi/");
    const lang = isHindi ? "hi" : "en";
    const url = `${SITE_URL}${path}`;
    const breadcrumbItems = [
      { name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" },
      { name: isHindi ? "IT सर्विसेज़" : "IT Services" },
    ];

    return {
      title: withBrandSuffix(IT_TITLE[lang]),
      description: IT_DESCRIPTION[lang],
      image: DEFAULT_IMAGE,
      url,
      ogType: "website",
      lang,
      alternateLangs: [
        { lang: "en", url: `${SITE_URL}/it-services` },
        { lang: "hi", url: `${SITE_URL}/hi/it-services` },
        { lang: "x-default", url: `${SITE_URL}/it-services` },
      ],
      jsonLd: [buildBreadcrumbJsonLd(breadcrumbItems), ...buildItJsonLd(isHindi, url, SITE_URL)],
      bodyHtml: buildItServicesBodyHtml(isHindi, breadcrumbItems),
    };
  }

  if (path === "/accounting-services" || path === "/hi/accounting-services") {
    const isHindi = path.startsWith("/hi/");
    const lang = isHindi ? "hi" : "en";
    const url = `${SITE_URL}${path}`;
    const breadcrumbItems = [
      { name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" },
      { name: isHindi ? "अकाउंटिंग सर्विसेज़" : "Accounting Services" },
    ];

    return {
      title: withBrandSuffix(AC_TITLE[lang]),
      description: AC_DESCRIPTION[lang],
      image: DEFAULT_IMAGE,
      url,
      ogType: "website",
      lang,
      alternateLangs: [
        { lang: "en", url: `${SITE_URL}/accounting-services` },
        { lang: "hi", url: `${SITE_URL}/hi/accounting-services` },
        { lang: "x-default", url: `${SITE_URL}/accounting-services` },
      ],
      jsonLd: [buildBreadcrumbJsonLd(breadcrumbItems), ...buildAcJsonLd(isHindi, url, SITE_URL)],
      bodyHtml: buildAccountingBodyHtml(isHindi, breadcrumbItems),
    };
  }

  if (STATIC_PAGES[path]) {
    const staticPage = STATIC_PAGES[path];
    const staticBreadcrumbItems = [{ name: "Home", path: "/" }, { name: staticPage.breadcrumb }];

    return {
      title: withBrandSuffix(staticPage.title),
      description: staticPage.description,
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      lang: staticPage.lang,
      jsonLd: [buildBreadcrumbJsonLd(staticBreadcrumbItems), ...(staticPage.extraJsonLd || [])],
      // Optional h1 for a page whose visible heading differs from its
      // <title> (only /gifting today); every other page keeps title as h1.
      bodyHtml: buildSimpleBodyHtml(staticBreadcrumbItems, staticPage.h1 || staticPage.title, staticPage.description),
    };
  }

  if (parts[0] === "articles" && parts[1]) {
    const data = await fetchJson(`${API_BASE}/api/articles/slug/${parts[1]}`);

    if (!data.success) return null;

    const article = data.article;
    const image = article.coverImage ? imgUrl(article.coverImage) : DEFAULT_IMAGE;
    const url = `${SITE_URL}/articles/${article.slug}`;
    const hasHindi = Boolean(article.titleHi);
    const hiUrl = `${SITE_URL}/hi/articles/${article.slug}`;

    const breadcrumbItems = [
      { name: "Home", path: "/" },
      { name: "Guides & Ideas", path: "/articles" },
      { name: article.title },
    ];

    return {
      title: `${article.title} | ${SITE_NAME}`,
      description: truncateAtWordBoundary(article.excerpt || article.title),
      image,
      url,
      ogType: "article",
      lang: "en",
      // Only advertised once a Hindi version actually exists — otherwise
      // this would hreflang-link to a URL that just redirects right back.
      alternateLangs: hasHindi
        ? [
            { lang: "en", url },
            { lang: "hi", url: hiUrl },
            { lang: "x-default", url },
          ]
        : undefined,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "Article",
          headline: article.title,
          description: article.excerpt,
          image,
          datePublished: article.createdAt,
          dateModified: article.updatedAt,
          inLanguage: "en",
          author: { "@type": "Organization", name: SITE_NAME },
          // Mirrors ArticleDetail.jsx's publisher.logo requirement.
          publisher: {
            "@type": "Organization",
            name: SITE_NAME,
            logo: {
              "@type": "ImageObject",
              url: `${SITE_URL}/icon-512.png`,
            },
          },
        },
        buildBreadcrumbJsonLd(breadcrumbItems),
      ],
      bodyHtml: buildRichContentBodyHtml(breadcrumbItems, article.title, article.content),
    };
  }

  if (parts[0] === "hi" && parts[1] === "articles" && parts[2]) {
    const data = await fetchJson(`${API_BASE}/api/articles/slug/${parts[2]}`);

    if (!data.success) return null;

    const article = data.article;
    const enUrl = `${SITE_URL}/articles/${article.slug}`;

    // No Hindi content authored for this article — same rule the client
    // route enforces (see ArticleDetail.jsx): a /hi/ URL only exists once
    // there's real Hindi content to serve there, otherwise redirect a
    // crawler straight to the real (English) page instead of a 404 or a
    // soft-404-looking English-under-a-Hindi-URL page.
    if (!article.titleHi) {
      return { redirect: enUrl };
    }

    const image = article.coverImage ? imgUrl(article.coverImage) : DEFAULT_IMAGE;
    const hiUrl = `${SITE_URL}/hi/articles/${article.slug}`;

    const breadcrumbItems = [
      { name: "होम", path: "/hi" },
      { name: "गाइड और आइडिया", path: "/hi/articles" },
      { name: article.titleHi },
    ];

    return {
      title: `${article.titleHi} | ${SITE_NAME}`,
      description: truncateAtWordBoundary(article.excerptHi || article.excerpt || article.titleHi),
      image,
      url: hiUrl,
      ogType: "article",
      lang: "hi",
      alternateLangs: [
        { lang: "en", url: enUrl },
        { lang: "hi", url: hiUrl },
        { lang: "x-default", url: enUrl },
      ],
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "Article",
          headline: article.titleHi,
          description: article.excerptHi || article.excerpt,
          image,
          datePublished: article.createdAt,
          dateModified: article.updatedAt,
          inLanguage: "hi",
          author: { "@type": "Organization", name: SITE_NAME },
          // Mirrors ArticleDetail.jsx's publisher.logo requirement.
          publisher: {
            "@type": "Organization",
            name: SITE_NAME,
            logo: {
              "@type": "ImageObject",
              url: `${SITE_URL}/icon-512.png`,
            },
          },
        },
        buildBreadcrumbJsonLd(breadcrumbItems),
      ],
      // Falls back to the English content if contentHi was never filled
      // in (titleHi/excerptHi existing doesn't guarantee the full body
      // was translated too) -- better than an empty body under a Hindi
      // URL.
      bodyHtml: buildRichContentBodyHtml(
        breadcrumbItems,
        article.titleHi,
        localizeContentLinksHi(article.contentHi || article.content),
      ),
    };
  }

  // Private/transactional/admin routes: the real SPA always renders its
  // own <Seo noindex /> tag for every one of these (confirmed across
  // client/src/pages/*) -- robots.txt's own comment documents the
  // intent explicitly: a crawler is MEANT to see a normal 200 page with
  // that tag, same as a real visitor, not be turned away. Without this
  // branch every one of these fell through to the generic `return null`
  // below, which the handler turns into a hard 404 -- confirmed live via
  // curl. Net indexing effect is the same either way (none of these were
  // ever going to be indexed), but a 404 for a perfectly working route is
  // a bot-vs-user status mismatch that risks false "Not Found" noise in
  // Search Console, and silently repeats for any future private route
  // added without its own dedicated buildMeta branch.
  const NOINDEX_ONLY_PATH_PATTERNS = [
    /^\/cart$/,
    /^\/checkout$/,
    /^\/account$/,
    /^\/addresses(\/.*)?$/,
    /^\/wishlist$/,
    /^\/compare$/,
    /^\/login$/,
    /^\/register$/,
    /^\/forgot-password$/,
    /^\/reset-password\/.*$/,
    /^\/newsletter\/unsubscribe$/,
    /^\/reminders\/unsubscribe$/,
    /^\/change-password$/,
    /^\/loyalty-history$/,
    /^\/edit-profile$/,
    /^\/my-orders(\/.*)?$/,
    /^\/tickets(\/.*)?$/,
    /^\/returns$/,
    /^\/notifications$/,
    /^\/search$/,
    /^\/price\/.*$/,
    // Snake game: a normal 200 page that carries <Seo noindex /> (see pages/PlaySnake.jsx).
    /^\/play$/,
    /^\/hi\/play$/,
    /^\/admin(\/.*)?$/,
  ];

  if (NOINDEX_ONLY_PATH_PATTERNS.some((re) => re.test(path))) {
    return {
      title: SITE_NAME,
      description: "",
      image: DEFAULT_IMAGE,
      url: `${SITE_URL}${path}`,
      ogType: "website",
      noindex: true,
    };
  }

  return null;
};

// Same bot-detection regex as vercel.json's `has` rewrite conditions and
// client/middleware.js's BOT_USER_AGENT — kept identical across all
// three by convention (see middleware.js's own comment on this). Needed
// HERE too now that product pages route real users to this same
// function as well (see vercel.json): the vercel.json `has` condition
// that used to gate bots vs real users at the routing layer no longer
// does that job for product pages, so this function has to tell them
// apart itself to decide whether bodyHtml is safe to inject.
// Baiduspider added (deep bug sweep, 2026-10-19) -- unlike every other
// crawler listed here, its name contains neither "bot"/"Bot" nor any
// other already-matched token, so it fell through entirely: for
// category/product pages (routed to every visitor, not just bots) it
// got the prepaintHtml-only real-user path instead of real bodyHtml --
// a non-JS crawler seeing a near-empty #root, the exact soft-404 risk
// this whole bot/real-user split exists to prevent. Keep this string
// identical across render.js/middleware.js/vercel.json (all 3 are
// confirmed in sync as of this fix).
const BOT_USER_AGENT_RE =
  /([bB]ot|Google|facebookexternalhit|WhatsApp|Pinterest|embedly|Quora Link Preview|Slurp|ia_archiver|Discordbot|TelegramBot|redirectionio|[Cc]hat[Gg][Pp][Tt]-[Uu]ser|[Pp]erplexity-[Uu]ser|[Cc]laude-[Uu]ser|[Mm]eta-[Ee]xternal[Aa]gent|Bytespider|[Aa]nthropic-[Aa][Ii]|[Cc]ohere-[Aa][Ii]|Baiduspider)/;

const injectMeta = (html, meta, isBot) => {
  let result = html;

  // Bots never execute JS, so this whole block (title/meta/og/canonical/
  // hreflang/JSON-LD) is the ONLY version of these tags they ever see,
  // same as before this file started also routing real users here (for
  // product pages). A real browser must NOT get this same string
  // injected server-side: react-helmet-async (Seo.jsx) sets every one of
  // these tags client-side already, the exact same way every other page
  // on the site always has, and it has no mechanism to find/remove a
  // pre-existing tag it didn't render itself — a server-injected
  // <title> here plus Helmet's own <title> once React mounts is exactly
  // the site-wide duplicate-<title> bug fixed in PR #290, just
  // reintroduced through a new path. Real users instead get ONLY
  // prepaintHtml/preloadData below — the actual <head> tags are left
  // untouched for Helmet to set, same as it always has.
  if (isBot) {
    const tags = `
    <title>${escapeHtml(meta.title)}</title>
    <meta name="description" content="${escapeHtml(meta.description)}" />
    <meta property="og:type" content="${meta.ogType}" />
    <meta property="og:site_name" content="${escapeHtml(meta.siteName || SITE_NAME)}" />
    <meta property="og:locale" content="${meta.lang === "hi" ? "hi_IN" : "en_US"}" />
    <meta property="og:title" content="${escapeHtml(meta.title)}" />
    <meta property="og:description" content="${escapeHtml(meta.description)}" />
    <meta property="og:image" content="${escapeHtml(meta.image)}" />
    <meta property="og:image:alt" content="${escapeHtml(meta.title)}" />
    <meta property="og:url" content="${escapeHtml(meta.url)}" />
    <link rel="canonical" href="${escapeHtml(meta.url)}" />
    ${meta.noindex ? '<meta name="robots" content="noindex, nofollow" />' : ""}
    ${
      meta.alternateLangs
        ? meta.alternateLangs
            .map(
              ({ lang, url }) =>
                `<link rel="alternate" hreflang="${escapeHtml(lang)}" href="${escapeHtml(url)}" />`,
            )
            .join("\n    ")
        : ""
    }
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(meta.title)}" />
    <meta name="twitter:description" content="${escapeHtml(meta.description)}" />
    <meta name="twitter:image" content="${escapeHtml(meta.image)}" />
    ${meta.jsonLd ? `<script type="application/ld+json">${safeJsonLdStringify(meta.jsonLd)}</script>` : ""}
  `;

    result = result
      .replace(/<title>.*?<\/title>/i, "")
      .replace(/<meta name="description"[^>]*>/i, "")
      .replace("</head>", `${tags}\n  </head>`);

    // Bots never execute JS, so content placed INSIDE #root is simply
    // what they read — no React ever mounts to reconcile against it.
    if (meta.bodyHtml) {
      result = result.replace(
        '<div id="root"></div>',
        `<div id="root">${meta.bodyHtml}</div>`,
      );
    }
  } else {
    // Real browser: client/src/main.jsx mounts React via
    // createRoot(#root).render(), which does NOT clear pre-existing
    // children of its container on first commit — anything placed
    // INSIDE #root here would survive as orphaned, duplicate markup
    // sitting next to (not replaced by) the real client-rendered page
    // (see scripts/build-home-html.mjs's header comment, which this
    // mirrors). prepaintHtml is built specifically to go OUTSIDE #root
    // as a sibling instead, same as the homepage hero placeholder — the
    // page's own component removes it via useLayoutEffect on mount.
    if (meta.prepaintHtml) {
      result = result.replace(
        '<div id="root"></div>',
        `${meta.prepaintHtml}\n    <div id="root"></div>`,
      );
    }

    // Lets the client skip its own redundant fetch for data this
    // function already fetched to build the meta tags above — see each
    // preloadData-producing branch's own comment for which global this
    // lands on. safeJsonLdStringify's "<" escaping guards the same
    // stored-XSS vector a review's text could hit in the JSON-LD script
    // above (a raw "</script>" sequence inside product/description text
    // would otherwise close this tag early).
    if (meta.preloadData) {
      // meta.preloadKey is always one of this file's own hardcoded
      // constants (e.g. "__PRELOADED_PRODUCT__"), never derived from
      // request/API data -- safe to interpolate as a bare identifier.
      result = result.replace(
        "</head>",
        `<script>window.${meta.preloadKey} = ${safeJsonLdStringify(meta.preloadData)};</script>\n  </head>`,
      );
    }
  }

  if (meta.lang) {
    result = result.replace(/<html([^>]*)>/i, (fullMatch, attrs) => {
      const withoutLang = attrs.replace(/\s*lang="[^"]*"/i, "");
      return `<html${withoutLang} lang="${escapeHtml(meta.lang)}">`;
    });
  }

  return result;
};

// Named exports for scripts/render-curtain-calculator.test.mjs (R7) and
// scripts/render-ghaziabad-store.test.mjs (G10/G11) only -- deep-equal
// checks against the client copy; not used by the handler itself.
export { CURTAIN_PAGE_EN, GHAZIABAD_COPY_EN, GHAZIABAD_WALK_IN_OPEN, buildGhaziabadBodyHtml, CS_GEETIKA_COPY };

// CS Geetika Mittal profile site: its bot HTML is built on dist/cs-geetika.html (CS icons, manifest,
// title; no shop branding, no Google Fonts), not on the shop's index.html. KILL SWITCH: set
// CS_SHELL_ENABLED to false to use index.html again for CS paths. client/middleware.js has its own
// copy of the flag; scripts/cs-shell-middleware.test.mjs fails if they differ.
const CS_SHELL_ENABLED = true;
const CS_SHELL_PATH = "/cs-geetika.html";
// Any letter case: a mistyped-case CS URL is still a 404 here, but on the CS shell (no shop branding or Meta Pixel).
const isCsPath = (path) => {
  const p = path.toLowerCase();
  return p === "/cs-geetika-mittal" || p.startsWith("/cs-geetika-mittal/");
};
// Exported for tests: which shell file the handler fetches for a path.
export const shellPathFor = (p, enabled = CS_SHELL_ENABLED) => (enabled && isCsPath(p) ? CS_SHELL_PATH : "/index.html");

export default async function handler(req, res) {
  const rawPath = (req.query.path || "/").toString();
  // vercel.json's category rewrite destination ("/category/:slug/:subslug*")
  // leaves a literal trailing "/" when there's no subcategory segment —
  // strip it here (once, for every branch) rather than patching each
  // consumer, so a stray slash never leaks into a canonical URL again.
  const path =
    rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;

  // Product pages route BOTH bots and real users here now (see
  // vercel.json) -- every other page type still only ever reaches this
  // function via a bot-gated rewrite, so isBot is always true for them
  // and this check is a no-op. Tells injectMeta whether it's safe to put
  // bodyHtml inside #root (bots only, see that function's own comment).
  const isBot = BOT_USER_AGENT_RE.test(req.headers["user-agent"] || "");
  // This function now returns a genuinely different body for the same
  // URL depending on isBot (bot gets bodyHtml-in-#root, real user gets a
  // sibling prepaint + preloaded data instead) -- Vary tells any cache
  // (Vercel's edge CDN included) to key on User-Agent too, not just the
  // URL, or a bot's cached response could be served to a real browser
  // (reintroducing the exact orphaned-duplicate-content bug this whole
  // split exists to avoid) or vice versa.
  res.setHeader("Vary", "User-Agent");

  const origin = `https://${req.headers.host}`;
  // Was a bare, un-timed-out, un-caught fetch -- every OTHER network call
  // in this file (fetchJson above) has a 6s timeout specifically to fail
  // fast into its own catch rather than hang/throw uncaught. This one had
  // neither, and sat OUTSIDE the try block below, so any transient
  // failure (DNS blip, cold-start lag, an unexpected Host header) threw
  // past the whole handler as a raw, unhandled 500 with zero HTML --
  // exactly the "no fallback" failure mode every other code path here
  // exists to avoid. The catch block below also falls back to this same
  // shellHtml on ITS OWN failures, so a minimal hardcoded shell is kept
  // here too, for when even this fetch can't succeed.
  let shellHtml;
  try {
    const shellPath = shellPathFor(path);
    const res = await fetch(`${origin}${shellPath}`, { signal: AbortSignal.timeout(6000) });
    // The CS shell must never be replaced by an error page: fall back to the minimal shell below
    // (which carries no branding). The shop's own fetch keeps its existing behaviour.
    if (shellPath === CS_SHELL_PATH && !res.ok) throw new Error(`CS shell fetch returned ${res.status}`);
    shellHtml = await res.text();
  } catch (shellError) {
    console.error("Bot prerender shell fetch error:", shellError);
    shellHtml =
      '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head><body><div id="root"></div></body></html>';
  }

  try {
    const meta = await buildMeta(path, {
      size: typeof req.query.size === "string" ? req.query.size.slice(0, 50) : undefined,
    });

    res.setHeader("Content-Type", "text/html; charset=utf-8");

    // A /hi/articles/:slug for an article with no Hindi content yet —
    // send the crawler straight to the real (English) page with a real
    // 301, the same outcome the client route reaches via <Navigate>.
    if (meta?.redirect) {
      res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600");
      res.redirect(301, meta.redirect);
      return;
    }

    if (!meta) {
      // A confidently-resolved "doesn't exist" (product/category/article
      // genuinely not found via the API, not a network hiccup — see catch
      // below) must say so with a real 404, not 200. Google was treating
      // the 200-with-generic-shell response as a "Soft 404": it looked
      // like a valid page with no distinguishing content, instead of a
      // clear signal to drop it from the index. Short cache so a
      // since-restored page isn't stuck behind a stale 404 for long.
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
      res.status(404).send(shellHtml);
      return;
    }

    res.setHeader(
      "Cache-Control",
      "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    );
    res.status(200).send(injectMeta(shellHtml, meta, isBot));
  } catch (error) {
    console.error("Bot prerender error:", error);

    // Fail open — a plain SPA shell is still a valid page, just without
    // the enriched meta tags this function exists to add. This path
    // fires on a Render.com backend cold-start/timeout (the 6s fetchJson
    // budget, see its own comment) — unlike the two branches above, it
    // never set any Cache-Control header at all, so a degraded, content-
    // free response hit during exactly that kind of transient blip could
    // sit in Vercel's edge cache under its own default policy and keep
    // being served to the NEXT crawl too, long after the backend
    // recovered. no-store means every request -- including a crawler's
    // very next attempt -- gets a genuine fresh try instead of a cached
    // miss (SEO/conversion audit, 2026-10-20).
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(shellHtml);
  }
}

// Generates sitemap.xml at request time instead of baking it in at deploy
// time. The old approach (a "prebuild" script writing a static
// public/sitemap.xml) meant a product added or removed through the admin
// panel wouldn't show up in — or drop out of — the sitemap until the next
// deploy, which could be days. This fetches the live catalog on every
// request instead, with CDN caching (see the Cache-Control header below)
// so it isn't hammering the API on every single crawl.
//
// Routed here via vercel.json's "/sitemap.xml" rewrite. Deliberately NOT
// also written as a static file in public/ — Vercel serves an exact
// filesystem match ahead of rewrites (see the homepage-bot-prerender note
// in api/render.js for the same gotcha confirmed live), so a leftover
// static sitemap.xml would silently shadow this function.

const SITE_URL = "https://www.mittalcollections.com";
const API_BASE =
  process.env.VITE_API_URL || "https://mittal-collections-api.onrender.com";

const STATIC_ROUTES = [
  "/",
  "/hi",
  "/trending",
  "/clearance-sale",
  "/new-arrivals",
  "/hi/new-arrivals",
  "/gifting",
  "/bulk-orders",
  "/hi/bulk-orders",
  "/rewards",
  "/about",
  "/contact",
  "/it-services",
  "/hi/it-services",
  "/accounting-services",
  "/hi/accounting-services",
  "/business",
  "/business/website-development",
  "/business/sell-with-us",
  "/business/how-it-works",
  "/business/contact",
  "/ghaziabad-home-furnishing-store",
  "/articles",
  "/hi/articles",
  "/curtain-size-calculator",
];

// No timeout previously meant a slow/cold Render backend could hang this
// function rather than failing fast into the catch below. 6s mirrors
// api/render.js's own fetchJson timeout for the same backend.
const fetchJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });

  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);

  return res.json();
};

// XML (unlike HTML) requires every one of these escaped in text content --
// a raw "&" or "<" in a product name (e.g. "Dev D'Decor Bedsheet - Grey &
// Blue") would otherwise produce invalid XML, not just a display glitch.
const escapeXml = (text) =>
  String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const slugify = (text) =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const productUrl = (p, isHindi = false) => {
  const slug = p.slug || slugify(p.name || "");
  const path = slug ? `/product/${p._id}/${slug}` : `/product/${p._id}`;
  return isHindi ? `/hi${path}` : path;
};

// A plain `?limit=1000` call silently truncates past 1000 products —
// getProducts only returns `hasMore`/pagination metadata once a `page`
// param is sent (see productController.js's isPaginated branch), so
// this walks pages until the catalog is exhausted instead of trusting
// a single request to return everything.
const PRODUCTS_PAGE_SIZE = 500;

const fetchAllProducts = async () => {
  const products = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    const data = await fetchJson(
      `${API_BASE}/api/products?page=${page}&limit=${PRODUCTS_PAGE_SIZE}`,
    );

    products.push(...data.products);
    hasMore = Boolean(data.hasMore);
    page += 1;
  }

  return products;
};

// `alternates` (only ever used for articles with a Hindi version) tells
// Google the English and Hindi URLs are translations of each other
// rather than separate/duplicate pages — same purpose as the hreflang
// <link> tags render.js adds for a crawler that lands via prerender.
// `lastmod` (an updatedAt ISO string, when the caller has one — static
// routes don't) is trimmed to a plain date, the common sitemap
// convention, rather than the full timestamp. `images` (product URLs
// only) adds Google's sitemap Image extension — a second, dedicated
// discovery path for Google Images alongside on-page <img> alt text,
// entirely missing before this.
const urlEntry = (loc, alternates, lastmod, images, imageTitle) => {
  const altLinks = alternates
    ? alternates
        .map(
          ({ lang, href }) =>
            `<xhtml:link rel="alternate" hreflang="${lang}" href="${SITE_URL}${href}"/>`,
        )
        .join("")
    : "";
  const lastmodTag = lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : "";
  // <image:title> is optional per Google's Image sitemap spec but gives
  // Google Images a caption signal beyond just the URL -- every image in
  // a product's gallery shares the product's own name since there's no
  // separate per-photo caption in the data (angle 1 vs angle 2 of the
  // same product don't have distinct descriptions).
  const titleTag = imageTitle ? `<image:title>${escapeXml(imageTitle)}</image:title>` : "";
  const imageTags = images
    ? images
        .map((url) => `<image:image><image:loc>${url}</image:loc>${titleTag}</image:image>`)
        .join("")
    : "";

  return `  <url><loc>${SITE_URL}${loc}</loc>${lastmodTag}${altLinks}${imageTags}</url>`;
};

// "/articles" and "/hi/articles" are a real URL pair among STATIC_ROUTES
// (every other static route has no Hindi counterpart) -- every
// per-article pair below already gets its alternates wired up correctly,
// but these two LISTING pages were being built via the plain
// `urlEntry(loc)` call just below with no alternates arg, so Google saw
// zero declared relationship between them despite the per-article pages
// getting it right.
const ARTICLES_LISTING_ALTERNATES = [
  { lang: "en", href: "/articles" },
  { lang: "hi", href: "/hi/articles" },
  { lang: "x-default", href: "/articles" },
];

// "/new-arrivals" and "/hi/new-arrivals" — same pairing as the articles
// listing (NewArrivalsPage.jsx and render.js declare the same hreflang).
const NEW_ARRIVALS_ALTERNATES = [
  { lang: "en", href: "/new-arrivals" },
  { lang: "hi", href: "/hi/new-arrivals" },
  { lang: "x-default", href: "/new-arrivals" },
];

// "/bulk-orders" and "/hi/bulk-orders" — same pairing (BulkOrders.jsx, render.js).
const BULK_ORDERS_ALTERNATES = [
  { lang: "en", href: "/bulk-orders" },
  { lang: "hi", href: "/hi/bulk-orders" },
  { lang: "x-default", href: "/bulk-orders" },
];

// "/" and "/hi" — the homepage pair. Added alongside the "/hi" route/
// render.js branch fix (2026-10-16); previously "/hi" wasn't even in
// STATIC_ROUTES, so it had no sitemap entry at all.
const HOME_ALTERNATES = [
  { lang: "en", href: "/" },
  { lang: "hi", href: "/hi" },
  { lang: "x-default", href: "/" },
];

export default async function handler(req, res) {
  const urls = [
    ...STATIC_ROUTES.map((loc) =>
      urlEntry(
        loc,
        loc === "/" || loc === "/hi"
          ? HOME_ALTERNATES
          : loc === "/articles" || loc === "/hi/articles"
          ? ARTICLES_LISTING_ALTERNATES
          : loc === "/new-arrivals" || loc === "/hi/new-arrivals"
          ? NEW_ARRIVALS_ALTERNATES
          : loc === "/bulk-orders" || loc === "/hi/bulk-orders"
          ? BULK_ORDERS_ALTERNATES
          : undefined,
      ),
    ),
  ];
  let degraded = false;

  try {
    const [categoriesRes, subcategoriesRes, products, articlesRes, pagesRes] =
      await Promise.all([
        fetchJson(`${API_BASE}/api/categories`),
        fetchJson(`${API_BASE}/api/subcategories`),
        fetchAllProducts(),
        fetchJson(`${API_BASE}/api/articles`),
        fetchJson(`${API_BASE}/api/pages`),
      ]);

    (pagesRes.pages || []).forEach((p) =>
      urls.push(urlEntry(`/policies/${p.slug}`, undefined, p.updatedAt)),
    );

    // /price/:maxPrice filter pages are deliberately excluded — they're
    // near-duplicate faceted views of the same small catalog, not unique
    // content worth Google's crawl budget (found while auditing GSC's
    // "Discovered – currently not indexed" report, 2026-08-10). The pages
    // themselves still work; they're just not advertised in the sitemap.
    // A Hindi pair is only advertised once the category/subcategory
    // actually has a Hindi name — same "don't advertise an untranslated
    // /hi/ URL" convention the article pairs below already use. Category/
    // Subcategory have nameHi (from an earlier Hindi backfill) but no
    // description/subtitle Hindi field yet; render.js's category branch
    // already falls back to the English body text for those on the /hi/
    // page, so the alternate is still worth advertising.
    categoriesRes.categories.forEach((c) => {
      const enPath = `/category/${c.slug}`;

      if (!c.nameHi) {
        urls.push(urlEntry(enPath, undefined, c.updatedAt));
        return;
      }

      const hiPath = `/hi/category/${c.slug}`;
      const alternates = [
        { lang: "en", href: enPath },
        { lang: "hi", href: hiPath },
        { lang: "x-default", href: enPath },
      ];

      urls.push(urlEntry(enPath, alternates, c.updatedAt));
      urls.push(urlEntry(hiPath, alternates, c.updatedAt));
    });

    // GET /api/subcategories only filters on the subcategory's own
    // isActive, not its parent category's — a deactivated category with
    // still-active subcategories would otherwise list
    // /category/{inactive-slug}/{subslug} here, a URL that 404s (see
    // render.js's category branch, which looks the category up in this
    // same already-filtered, active-only categories list and returns
    // null — a real 404 — when it's not found). Cross-check against the
    // active category slugs already fetched above instead of trusting
    // the subcategory endpoint's own category field.
    const activeCategorySlugs = new Set(categoriesRes.categories.map((c) => c.slug));

    // A subcategory that's the sole member of its own group (same
    // category + same groupLabel) canonicalizes to its parent category
    // URL instead of its own -- render.js's buildCategoryMeta and
    // CategoryPage.jsx both do this (subcategoryIsOnlyGroupOption /
    // activeSubcategoryIsOnlyGroupOption) to avoid a duplicate-content
    // pair. The sitemap used to not know this and advertised a separate
    // /category/{cat}/{sub} (+ /hi/ pair) entry anyway -- a real,
    // live-confirmed hreflang mismatch, since the page itself serves a
    // canonical pointing elsewhere. Skip advertising a dedicated entry
    // for these; the parent category's own sitemap entry already covers
    // the URL Google will actually see.
    // A subcategory that is the only one in its group used to ALWAYS be
    // canonicalised to its parent category, on the assumption that it shows the
    // same products. That's only true when it holds every one of the
    // category's products (comforters / Microfibre, 17 of 17); a genuine subset
    // (doormats / Anti-Slip, 9 of 22) is its own page and must keep its own
    // canonical + sitemap entry. Same rule in render.js, sitemap.js and
    // CategoryPage.jsx -- keep them identical. Without counts (older API) it
    // falls back to the old behaviour.
    const categoryById = new Map(categoriesRes.categories.map((c) => [String(c._id), c]));
    const coversWholeCategory = (sub) => {
      const category = categoryById.get(String(sub.category?._id));
      return (
        typeof sub.productCount !== "number" ||
        typeof category?.productCount !== "number" ||
        sub.productCount >= category.productCount
      );
    };

    const ownGroupCounts = new Map();
    (subcategoriesRes.subcategories || []).forEach((s) => {
      const key = `${s.category?._id}:${s.groupLabel}`;
      ownGroupCounts.set(key, (ownGroupCounts.get(key) || 0) + 1);
    });

    (subcategoriesRes.subcategories || []).forEach((s) => {
      if (!(s.category?.slug && activeCategorySlugs.has(s.category.slug))) return;

      const isOnlyGroupOption = ownGroupCounts.get(`${s.category?._id}:${s.groupLabel}`) === 1;
      if (isOnlyGroupOption && coversWholeCategory(s)) return;

      const enPath = `/category/${s.category.slug}/${s.slug}`;

      if (!s.nameHi) {
        urls.push(urlEntry(enPath, undefined, s.updatedAt));
        return;
      }

      const hiPath = `/hi/category/${s.category.slug}/${s.slug}`;
      const alternates = [
        { lang: "en", href: enPath },
        { lang: "hi", href: hiPath },
        { lang: "x-default", href: enPath },
      ];

      urls.push(urlEntry(enPath, alternates, s.updatedAt));
      urls.push(urlEntry(hiPath, alternates, s.updatedAt));
    });
    // Same nameHi-gated en/hi reciprocal-pair pattern as categories/
    // subcategories/articles above -- products never got this before
    // (zero alternates, even in English), the one remaining gap from
    // the original hreflang rollout.
    products.forEach((p) => {
      const enPath = productUrl(p);
      // Main photo first -- Google treats the first <image:loc> as the
      // lead image, and images[] keeps upload order (render.js does the same).
      const images = p.images?.length && p.image ? [p.image, ...p.images.filter((u) => u !== p.image)] : p.images;

      if (!p.nameHi) {
        urls.push(urlEntry(enPath, undefined, p.updatedAt, images, p.name));
        return;
      }

      const hiPath = productUrl(p, true);
      const alternates = [
        { lang: "en", href: enPath },
        { lang: "hi", href: hiPath },
        { lang: "x-default", href: enPath },
      ];

      urls.push(urlEntry(enPath, alternates, p.updatedAt, images, p.name));
      urls.push(urlEntry(hiPath, alternates, p.updatedAt, images, p.nameHi));
    });

    // A Hindi version is only advertised (and only gets its own sitemap
    // entry) once titleHi is actually filled in — see Article.js and
    // ArticleDetail.jsx's own comments on why an untranslated /hi/ URL
    // shouldn't exist as far as Google's concerned.
    articlesRes.articles.forEach((a) => {
      const enPath = `/articles/${a.slug}`;

      if (!a.titleHi) {
        urls.push(urlEntry(enPath, undefined, a.updatedAt));
        return;
      }

      const hiPath = `/hi/articles/${a.slug}`;
      const alternates = [
        { lang: "en", href: enPath },
        { lang: "hi", href: hiPath },
        { lang: "x-default", href: enPath },
      ];

      urls.push(urlEntry(enPath, alternates, a.updatedAt));
      urls.push(urlEntry(hiPath, alternates, a.updatedAt));
    });
  } catch (error) {
    console.error("Sitemap generation error, serving static routes only:", error);
    degraded = true;
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join("\n")}
</urlset>
`;

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  // A backend hiccup degrades this to only the 12 static routes (see the
  // catch above) — caching that for up to a day at the edge would hide
  // the entire catalog from Google's sitemap fetch that whole time.
  // Cache it for a minute instead so the next crawl attempt self-heals
  // quickly once the backend recovers.
  res.setHeader(
    "Cache-Control",
    degraded
      ? "public, max-age=60, s-maxage=60"
      : "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
  );
  res.status(200).send(xml);
}

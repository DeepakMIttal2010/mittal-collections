import { imgUrl, imgSrcSet } from "../services/api";
import Seo from "../components/Seo";
import PincodeChecker from "../components/PincodeChecker";
import ProductDetailsSkeleton from "./ProductDetailsSkeleton";
import ProductReviews from "../components/ProductReviews";
import ProductQuestions from "../components/ProductQuestions";
import { getStockStatus } from "../utils/stock";
import { productUrl } from "../utils/productUrl";
import { buildBreadcrumbJsonLd } from "../utils/breadcrumbJsonLd";
import { SITE_URL } from "../utils/siteUrl";
import Breadcrumbs from "../components/Breadcrumbs";
import { subscribeStockAlert } from "../services/productService";
import { getSiteSettings } from "../services/settingsService";
import { calculateDeliveryFee } from "../utils/shipping";
import { toWhatsAppNumber } from "../utils/whatsapp";
import { stripHtml } from "../utils/stripHtml";
import { truncateAtWordBoundary } from "../utils/truncateMetaDescription";
import { sanitizeDescriptionHtml } from "../utils/sanitizeDescriptionHtml";
import { handleImageError } from "../utils/imageFallback";
import { toast } from "react-toastify";
import { trackViewItem, trackWhatsAppEnquiryClick } from "../utils/analytics";
import { buildEnquiryUrl } from "../utils/whatsappEnquiry";
import { useListImpression } from "../hooks/useListImpression";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams, useNavigate, useLocation, Link, Navigate } from "react-router-dom";
import {
  FaStar,
  FaShoppingCart,
  FaHeart,
  FaSearchPlus,
  FaSearchMinus,
  FaTimes,
  FaChevronLeft,
  FaChevronRight,
  FaPlay,
  FaEye,
  FaGift,
  FaMoneyBillWave,
  FaUndoAlt,
  FaLock,
  FaMedal,
  FaBan,
  FaPalette,
  FaTruck,
  FaRulerCombined,
  FaExchangeAlt,
} from "react-icons/fa";
import {
  FaFacebookF,
  FaXTwitter,
  FaPinterestP,
  FaEnvelope,
  FaWhatsapp,
} from "react-icons/fa6";

import {
  getProductById,
  getProductsByCategory,
  getRelatedProducts,
} from "../services/productService";
import { useCartActions } from "../context/CartContext";
import { useWishlist } from "../context/WishlistContext";
import { useCompare } from "../context/CompareContext";
import { useAuth } from "../context/AuthContext";
import ProductCard from "../components/ProductCard/ProductCard";
import RecentlyViewed from "../components/RecentlyViewed/RecentlyViewed";
import { addRecentlyViewed } from "../utils/recentlyViewed";
import { getProductViewCount } from "../services/analyticsService";
import { getPublicRewardsInfo } from "../services/rewardsService";
import AutoCompareTable from "../components/AutoCompareTable";
import BuyingGuides from "../components/BuyingGuides";
import BulkEnquiryBox from "../components/BulkEnquiryBox";
import { bulkKindForProduct } from "../utils/bulkEnquiry";
import { localizeSize } from "../utils/localizeSize";
import { useLanguage } from "../context/LanguageContext";
import { isHindiPath } from "../utils/hindiPath";
import { verifiedMrp, verifiedDiscountPercent } from "../utils/verifiedMrp";
import { curtainPanelTexts } from "../utils/curtainPanel";

function ProductDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t, language, setLanguage } = useLanguage();
  // The URL prefix decides which content renders — a /hi/ URL is a
  // distinct, search-indexable page (see render.js and sitemap.js), so
  // canonical/hreflang/JSON-LD stay correct regardless of the visitor's
  // own toggle. Same pattern ArticleDetail.jsx/CategoryPage.jsx already
  // use for their own /hi/ URLs.
  const isHindi = isHindiPath(location.pathname);
  const hasSyncedLanguageRef = useRef(false);

  const [product, setProduct] = useState(null);
  const bulkKind = bulkKindForProduct(product);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState(1);
  // What this page's own PIN check said ({ pincode, status } or null): decides whether the green
  // WhatsApp button is "Order on WhatsApp" (verified serviceable UP PIN) or "Ask on WhatsApp".
  const [pinCheck, setPinCheck] = useState(null);
  const [zoomStyle, setZoomStyle] = useState({});
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);
  const [mainImageLoaded, setMainImageLoaded] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const lightboxRef = useRef(null);
  const [isLightboxZoomed, setIsLightboxZoomed] = useState(false);
  const [relatedProducts, setRelatedProducts] = useState([]);
  const [bundleProducts, setBundleProducts] = useState([]);
  const [bundleCategory, setBundleCategory] = useState(null);
  const [bundleDiscountPercent, setBundleDiscountPercent] = useState(0);
  const [viewCount, setViewCount] = useState(0);
  // Filled by <ProductReviews onLoaded>: one reviews fetch, shared (PDP-02).
  const [reviewStats, setReviewStats] = useState({
    averageRating: 0,
    totalReviews: 0,
  });

  const [descExpanded, setDescExpanded] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [notifySubmitted, setNotifySubmitted] = useState(false);
  const [notifySending, setNotifySending] = useState(false);
  const [earnRate, setEarnRate] = useState(null);
  const [faqItems, setFaqItems] = useState([]);
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [defaultReturnPeriodDays, setDefaultReturnPeriodDays] = useState(7);
  const [shippingSettings, setShippingSettings] = useState(null);

  const relatedScrollRef = useRef(null);
  const bundleScrollRef = useRef(null);
  // GA4 impressions for "You may also like", once per product page.
  const relatedListRef = useListImpression({
    listId: "product_related",
    listName: "product_related",
    products: relatedProducts,
    resetKey: id,
  });

  const { addToCart } = useCartActions();
  const { toggleCompare, isInCompare } = useCompare();
  const { wishlistItems, addToWishlist, removeFromWishlist } = useWishlist();
  const { user, isLoggedIn } = useAuth();

  // Removes render.js's server-rendered prepaint (a plain DOM sibling of
  // #root, never inside it -- see render.js's buildProductPrepaintHtml
  // for why) synchronously before the browser's next paint, same pattern
  // as Hero.jsx's own cleanup for the homepage's SSR hero placeholder. A
  // no-op on every page except a first load of a product page (the only
  // route render.js prepaints for real users today) and on any later
  // remount once it's already gone.
  useLayoutEffect(() => {
    document.getElementById("product-ssr-placeholder")?.remove();
  }, []);

  // CX-04: the mobile sticky Add-to-Cart bar (bottom of this component)
  // sits exactly where the floating WhatsApp / Back-to-top buttons float
  // (bottom-20), so they covered its price and the button's right end.
  // While this page is mounted, index.css lifts both floats above the bar
  // (below lg only, where the bar exists). Removed again on unmount, so no
  // other page changes.
  useEffect(() => {
    document.body.classList.add("has-sticky-buy-bar");
    return () => document.body.classList.remove("has-sticky-buy-bar");
  }, []);

  useEffect(() => {
    getPublicRewardsInfo().then((response) => {
      if (response.success) setEarnRate(response.loyalty.earnRate);
    });
  }, []);

  // Product photos are progressive JPEGs — on a slow connection the
  // browser paints a blurry, low-detail first pass before the full
  // image resolves, which briefly looks broken. Hide the image behind
  // a plain placeholder until it's actually decoded, then reveal it.
  useEffect(() => {
    setMainImageLoaded(false);
  }, [activeMediaIndex, product?._id]);

  useEffect(() => {
    if (user?.email) setNotifyEmail(user.email);
  }, [user]);

  useEffect(() => {
    getSiteSettings().then((response) => {
      if (!response.success) return;

      if (response.settings.phone) setWhatsappPhone(response.settings.phone);
      if (response.settings.defaultReturnPeriodDays) {
        setDefaultReturnPeriodDays(response.settings.defaultReturnPeriodDays);
      }
      setShippingSettings(response.settings);
    });
  }, []);

  useEffect(() => {
    // Without this, navigating from product A to product B while A's
    // fetch is still in flight — e.g. clicking a related product before
    // a slow response resolves — lets A's `.then` chain fire after B's
    // and silently overwrite the screen (and add-to-cart target) back to
    // product A while the URL still shows B. Same guard Checkout.jsx's
    // pincode-check effect already uses.
    let cancelled = false;

    const loadProduct = async () => {
      setLoading(true);
      // Was never reset here -- navigating from a successfully-loaded
      // product A to a product B whose fetch then fails (a real 404, or
      // a transient error) left `product` holding A's stale data, since
      // setProduct() only ever runs inside the success branch below.
      // Render is gated on `!product`, so with a stale truthy product
      // the page silently rendered A's full page (images, price, Add
      // to Cart/Buy Now targets) under B's URL instead of either error
      // branch -- both of which were effectively unreachable once any
      // product had ever loaded successfully in this session.
      setProduct(null);
      setRelatedProducts([]);
      setBundleProducts([]);
      setBundleCategory(null);
      setBundleDiscountPercent(0);
      // The rating line and FAQ data come from <ProductReviews>/<ProductQuestions>
      // (onLoaded) and are only replaced when the new product's request
      // succeeds: without this reset a failed request left the previous
      // product's rating and FAQ on the next product.
      setReviewStats({ averageRating: 0, totalReviews: 0 });
      setFaqItems([]);

      const response = await getProductById(id);

      if (cancelled) return;

      // Only a confirmed 404 counts as "doesn't exist" — a transient
      // failure (cold-starting backend, network blip) must not render
      // the same not-found/noindex state, or a slow response to a
      // crawler silently tells Google to drop a real, live product.
      setLoadFailed(!response.success && !response.notFound);

      if (response.success) {
        setProduct(response.product);
        // A ?size=... link (the Google Shopping feed sends one per size,
        // and each size's Offer url points at one) opens that size, so the
        // price shown matches the listing; otherwise default to the first
        // size that's in stock — opening on a sold-out first size showed
        // "Out of stock" with Add to Cart disabled while other sizes were
        // available. Only when every size is sold out does it fall back
        // to the first one.
        const wantedSize = new URLSearchParams(window.location.search).get("size");
        const variants = response.product.variants || [];
        setSelectedVariant(
          (wantedSize && variants.find((v) => v.size === wantedSize)) ||
            variants.find((v) => v.stock > 0) ||
            variants[0] ||
            null,
        );
        setQuantity(1);
        addRecentlyViewed(response.product._id);
        trackViewItem(response.product);

        getProductViewCount(response.product._id).then((viewRes) => {
          if (!cancelled && viewRes.success) setViewCount(viewRes.count);
        });

        const initialIndex = response.product.images?.indexOf(
          response.product.image,
        );
        setActiveMediaIndex(initialIndex >= 0 ? initialIndex : 0);

        const categoryId = response.product.category?._id;

        if (categoryId) {
          // Independent of each other — fetch together instead of
          // waterfalling, and only chain the bundle-partner fetch after
          // since it needs settingsRes's matched rule first.
          // Related: max 8, ranked on the server (PDP audit PR-1), not
          // the whole category. The server never returns this product.
          const [relatedRes, settingsRes] = await Promise.all([
            getRelatedProducts(id),
            getSiteSettings(),
          ]);

          if (cancelled) return;

          if (relatedRes.success) {
            setRelatedProducts(relatedRes.products);
          }

          const matchedRule = (settingsRes.settings?.bundleRules || [])
            .filter((rule) => rule.isActive)
            .find(
              (rule) =>
                rule.categoryA?._id === categoryId ||
                rule.categoryB?._id === categoryId,
            );

          if (matchedRule) {
            const partnerCategory =
              matchedRule.categoryA?._id === categoryId
                ? matchedRule.categoryB
                : matchedRule.categoryA;

            // Only 8 are shown: ask for 8 instead of the whole partner
            // category (Bedsheets alone is 64 cards, 484 KB).
            const bundleRes = await getProductsByCategory(
              partnerCategory._id,
              { limit: 8 },
            );

            if (cancelled) return;

            if (bundleRes.success) {
              setBundleProducts(bundleRes.products.slice(0, 8));
              setBundleCategory(partnerCategory);
              setBundleDiscountPercent(matchedRule.discountPercent);
            }
          }
        }
      }

      if (!cancelled) setLoading(false);
    };

    loadProduct();

    return () => {
      cancelled = true;
    };
  }, [id]);

  // Keeps the language toggle in sync with the URL -- same corrected
  // pattern CategoryPage.jsx/ArticleDetail.jsx use (see CategoryPage.jsx's
  // own comment for the bug this fixes): the URL is authoritative on
  // first load (sync the toggle to match it, don't fight it), and only a
  // later, genuine toggle click triggers a navigate.
  //
  // The first-load branch below used to only force the toggle TO "hi"
  // (`if (isHindi && language !== "hi")`), never back to "en" -- so a
  // visitor arriving at an English /product/... URL with a stale "hi"
  // toggle left over from browsing a /hi/ page earlier kept `language`
  // stuck on "hi" forever on this page. Nearly all of this page's own
  // visible content (name, description, specs, buttons -- everything
  // except the canonical/JSON-LD bits that already read `isHindi`
  // directly) is driven by `t()`, which reads this toggle, not the URL
  // -- so the whole page rendered in Hindi on a plain English URL.
  // Confirmed live by the user, 2026-10-13. Now syncs to match the URL
  // in BOTH directions on first load, not just one.
  useEffect(() => {
    if (!product) return;

    if (!hasSyncedLanguageRef.current) {
      hasSyncedLanguageRef.current = true;
      if ((language === "hi") !== isHindi) setLanguage(isHindi ? "hi" : "en");
      return;
    }

    const wantHindi = language === "hi";
    if (wantHindi === isHindi) return;
    // Same guard as ArticleDetail.jsx: with no Hindi name there's no /hi/
    // page (the render below redirects it to English), so following the
    // toggle there bounced English <-> /hi/ forever.
    if (wantHindi && !product.nameHi) return;
    navigate(productUrl(product, wantHindi), { replace: true });
  }, [isHindi, language, product, navigate, setLanguage]);

  const scrollRelated = (direction) => {
    if (!relatedScrollRef.current) return;

    relatedScrollRef.current.scrollBy({
      left: direction === "next" ? 320 : -320,
      behavior: "smooth",
    });
  };

  const scrollBundle = (direction) => {
    if (!bundleScrollRef.current) return;

    bundleScrollRef.current.scrollBy({
      left: direction === "next" ? 320 : -320,
      behavior: "smooth",
    });
  };

  const THUMB_LIMIT = 5;

  // Falls back to the same hero image Seo.jsx/render.js use when a
  // product has neither `images` nor a singular `image` set (both
  // schema-optional, empty-string default) -- without this, an empty
  // array here fed straight into productJsonLd.image below, an empty
  // schema.org Product.image, which Google requires non-empty.
  const productImages = product?.images?.length
    ? product.images
    : product?.image
      ? [product.image]
      : ["https://res.cloudinary.com/y2gghpvz/image/upload/w_1200,h_630,c_fill,g_auto,q_auto,f_auto/v1788778399/mittal-collections/b7qfxz8qsnqigmpttuyb.jpg"];
  const productVideos = product?.videos || [];

  const mediaItems = [
    ...productImages.map((url) => ({ type: "image", url })),
    ...productVideos.map((url) => ({ type: "video", url })),
  ];

  const activeMedia = mediaItems[activeMediaIndex] || mediaItems[0];
  const hasThumbnails = mediaItems.length > 1;

  const visibleThumbCount =
    mediaItems.length > THUMB_LIMIT ? THUMB_LIMIT - 1 : mediaItems.length;
  const visibleThumbs = mediaItems.slice(0, visibleThumbCount);
  const overflowCount = mediaItems.length - visibleThumbCount;

  // Touchscreens fire a synthetic mousemove on tap but never a matching
  // mouseleave, so the hover-zoom would set scale(2) once and never reset —
  // leaving the image permanently zoomed on whatever point was tapped.
  // Only wire the effect up for real pointer devices that support hover.
  const supportsHoverZoom =
    typeof window !== "undefined" &&
    window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;

  const handleMouseMove = (e) => {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - left) / width) * 100;
    const y = ((e.clientY - top) / height) * 100;

    setZoomStyle({
      transformOrigin: `${x}% ${y}%`,
      transform: "scale(2)",
    });
  };

  const handleMouseLeave = () => {
    setZoomStyle({ transform: "scale(1)" });
  };

  const handleAddToCart = () => {
    addToCart(product, quantity, selectedVariant);
  };

  const handleBuyNow = () => {
    addToCart(product, quantity, selectedVariant);
    navigate(isLoggedIn ? "/checkout" : "/login?redirect=/checkout");
  };

  const openLightboxAt = (index) => {
    setIsLightboxZoomed(false);
    setLightboxIndex(index);
  };

  const openLightbox = () => openLightboxAt(activeMediaIndex);

  const closeLightbox = () => {
    setIsLightboxZoomed(false);
    setLightboxIndex(null);
  };

  const showPrevImage = () => {
    setIsLightboxZoomed(false);
    setLightboxIndex(
      (prev) => (prev - 1 + mediaItems.length) % mediaItems.length,
    );
  };

  const showNextImage = () => {
    setIsLightboxZoomed(false);
    setLightboxIndex((prev) => (prev + 1) % mediaItems.length);
  };

  const toggleLightboxZoom = () => setIsLightboxZoomed((prev) => !prev);

  useEffect(() => {
    if (lightboxIndex === null) return;

    const handleKeyDown = (e) => {
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowLeft") showPrevImage();
      if (e.key === "ArrowRight") showNextImage();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightboxIndex]);

  // Focus management only — this lightbox already had real Escape/Arrow
  // handling (above) before the rest of the app's modals did, but like
  // them it never moved focus in on open or back out on close, and had
  // no role/aria-modal for assistive tech. Kept separate from the
  // keydown effect above rather than routed through the shared
  // useModalA11y hook, since that hook's own Escape/Tab handling would
  // otherwise double up with the Escape/Arrow logic already here.
  useEffect(() => {
    if (lightboxIndex === null) return undefined;

    const previouslyFocused = document.activeElement;
    const frame = requestAnimationFrame(() => lightboxRef.current?.focus());

    return () => {
      cancelAnimationFrame(frame);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [lightboxIndex]);

  const isWishlisted = product
    ? wishlistItems.some((item) => item._id === product._id)
    : false;

  const handleWishlistToggle = () => {
    if (isWishlisted) {
      removeFromWishlist(product._id);
    } else {
      addToWishlist(product);
    }
  };

  if (loading) {
    return <ProductDetailsSkeleton />;
  }

  if (!product && loadFailed) {
    // A fetch failure, not a confirmed 404 — the product may well
    // exist, so this deliberately renders no <Seo noindex> at all
    // (see getProductById's comment). A real visitor gets a retry
    // instead of a permanent dead end.
    return (
      <div className="p-16 text-center">
        <h2 className="text-xl font-semibold text-slate-800 mb-4">
          {t(
            "Something went wrong loading this product",
            "इस प्रोडक्ट को लोड करने में समस्या हुई",
          )}
        </h2>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="text-blue-600 hover:underline"
        >
          {t("Try again", "फिर से कोशिश करें")}
        </button>
      </div>
    );
  }

  if (!product) {
    // A fixed, well-known set rather than an API fetch — this is an
    // error page (rare, and already renders with no product data to
    // work from), not worth a network round-trip just to suggest where
    // else to look. Mirrors the top-level categories the main nav
    // itself leads with.
    const suggestedCategories = [
      { slug: "bedsheets", label: t("Bedsheets", "बेडशीट") },
      { slug: "curtains", label: t("Curtains", "पर्दे") },
      { slug: "comforters", label: t("Comforters", "कम्फर्टर") },
      { slug: "cushion-covers", label: t("Cushion Covers", "कुशन कवर") },
    ];

    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <Seo title="Product Not Found" noindex />

        <p className="text-sm font-semibold text-amber-600 mb-3">404</p>

        <h2 className="text-xl font-semibold text-slate-800 mb-4">
          {t("Product Not Found", "प्रोडक्ट नहीं मिला")}
        </h2>

        <p className="text-slate-600 mb-8">
          {t(
            "This product may have been removed, sold out permanently, or the link may be incorrect.",
            "यह प्रोडक्ट हटाया जा चुका है, हमेशा के लिए खत्म हो गया है, या लिंक गलत हो सकता है।",
          )}
        </p>

        <Link
          to="/"
          className="inline-block bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-8 py-3.5 transition-colors mb-8"
        >
          {t("Back to Home", "होम पर वापस जाएं")}
        </Link>

        <div>
          <p className="text-sm text-slate-500 mb-3">
            {t("Or browse a category:", "या एक कैटेगरी देखें:")}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {suggestedCategories.map((category) => (
              <Link
                key={category.slug}
                to={`${isHindi ? "/hi" : ""}/category/${category.slug}`}
                className="text-sm bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-full px-4 py-2 transition-colors"
              >
                {category.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Same rule Articles/Categories already enforce: a /hi/ URL only
  // exists once there's a real Hindi name to serve there. Dormant today
  // (all 155 products have nameHi) but closes the gap for a future
  // product added without an immediate Hindi backfill.
  if (isHindi && !product.nameHi) {
    return <Navigate to={productUrl(product, false)} replace />;
  }

  // Real share links reflect wherever the site is actually being viewed
  // from (so it also works correctly off a staging/preview domain);
  // canonicalUrl is the fixed production domain, matching every other
  // page's <Seo url=...> convention instead of drifting with the host.
  const shareUrl = `${window.location.origin}${productUrl(product, isHindi)}`;
  const canonicalUrl = `${SITE_URL}${productUrl(product, isHindi)}`;
  const shareText = product.name;
  const displayDescription = t(product.description, product.descriptionHi);
  const displayDescriptionText = stripHtml(displayDescription);

  // Size variants (e.g. Curtains sold as 7x4/9x4) each carry their own
  // price/MRP/stock — once a size is selected these override the
  // top-level product fields, which otherwise just mirror the first
  // variant as a sane pre-selection default (see Product.js).
  const hasVariants = product.variants?.length > 0;
  const displayPrice = selectedVariant ? selectedVariant.price : product.price;
  // Only a verified printed MRP is shown (0 = show selling price only).
  const displayMrp = verifiedMrp(product, selectedVariant || product);
  const displayStock = selectedVariant ? selectedVariant.stock : product.stock;
  // CX-01: one source for the per-panel texts shown next to the price, in
  // the explainer and in the mobile sticky bar -- all keyed to the SAME
  // selected size, so switching 7x4 -> 9x4 -> 7x4 keeps them in step.
  const panel = curtainPanelTexts(
    product,
    hasVariants ? selectedVariant?.size : product.size,
    language === "hi",
  );
  // product.name already carries the exact dimension by convention (see
  // seo_title_convention) -- appending the variant/product size here
  // used to duplicate it (confirmed live across every sampled product,
  // one case 3x over, pushing titles past 200 chars), so the name alone
  // is the title. Driven by isHindi (the URL), not the toggle -- matches
  // render.js's bot-prerender path for the same /hi/ URL.
  const seoTitle = isHindi ? product.nameHi : product.name;

  const pointsPreview = earnRate
    ? Math.floor((displayPrice * quantity) / earnRate)
    : 0;

  const handleNotifySubmit = async (e) => {
    e.preventDefault();

    setNotifySending(true);
    // The specific size this shopper is looking at, not just the
    // product -- otherwise the server has no way to tell which size
    // they actually want notified (see notifyStockAlertSubscribers'
    // own comment, deep bug sweep, 2026-10-19).
    const response = await subscribeStockAlert(
      product._id,
      notifyEmail,
      selectedVariant?.size,
    );
    setNotifySending(false);

    if (response.success) {
      setNotifySubmitted(true);
    } else {
      alert(response.message || t("Unable to subscribe", "सब्सक्राइब नहीं हो सका"));
    }
  };

  const shareLinks = [
    {
      label: "Facebook",
      icon: FaFacebookF,
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
    },
    {
      label: "X",
      icon: FaXTwitter,
      href: `https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
    },
    {
      label: "Pinterest",
      icon: FaPinterestP,
      href: `https://pinterest.com/pin/create/button/?url=${encodeURIComponent(shareUrl)}&media=${encodeURIComponent(imgUrl(product.image))}&description=${encodeURIComponent(shareText)}`,
    },
    {
      label: "Email",
      icon: FaEnvelope,
      href: `mailto:?subject=${encodeURIComponent(shareText)}&body=${encodeURIComponent(shareUrl)}`,
    },
    {
      label: "WhatsApp",
      icon: FaWhatsapp,
      href: `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`,
    },
  ];

  const discount = verifiedDiscountPercent(product, selectedVariant || product);

  // Google's Rich Results Test flags this as "optional" but it's what
  // unlocks the return window shown directly on the free listing — built
  // from the same return-policy data the checkout page already uses.
  // There is deliberately no shippingDetails: a country-level "IN"
  // destination would advertise delivery to all of India, while orders are
  // limited to eligible Uttar Pradesh PIN codes. Merchant Center's own
  // shipping settings are managed separately (not from this code) and still
  // need the owner's review to match the UP-only delivery area.
  const effectiveReturnDaysForSeo =
    product.returnPeriodDays || defaultReturnPeriodDays;

  // Return terms shared by every Offer of this product.
  const offerTerms = {
    hasMerchantReturnPolicy: product.isReturnable
      ? {
          "@type": "MerchantReturnPolicy",
          applicableCountry: "IN",
          returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
          merchantReturnDays: effectiveReturnDaysForSeo,
          // Confirmed against the live Returns policy page text
          // ("Return pickup is completely free") rather than assumed.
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

  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    // Matches the page's own visible language (isHindi, from the URL) --
    // structured data disagreeing with what's actually on the page is
    // the same class of issue the brand-hardcoding fix addressed earlier.
    name: isHindi ? product.nameHi : product.name,
    description: stripHtml(isHindi ? product.descriptionHi || product.description : product.description),
    // Google's Product rich-result guidance wants multiple angles when
    // they exist, not just the main photo — productImages already
    // excludes videos (see mediaItems above) and falls back to the
    // single product.image when no gallery array is set.
    // Main photo first: Google uses image[0] as the lead image, and the
    // gallery array keeps upload order, so on most products images[0] was
    // not the photo the admin picked as main (the og:image).
    image: [
      ...(product.image && productImages.includes(product.image) ? [product.image] : []),
      ...productImages.filter((url) => url !== product.image),
    ].map((url) => imgUrl(url)),
    // The product's own Mongo _id — already the unique identifier used
    // everywhere else (product URLs, the Merchant Center/Meta feed's
    // <g:id>), matching render.js's bot-prerendered version of this same
    // JSON-LD block exactly. Deliberately NOT generateProductNumber
    // (costCipher.js), which encodes purchase price/date for the admin's
    // shelf-label tool — that would publish cost price in public structured
    // data. Without this, a bot that executes JS (hydrating past the
    // server-prerendered markup) would see a Product entity missing `sku`
    // where the pre-hydration one had it — a conflicting-data signal for
    // the same URL rather than a clean duplicate.
    sku: product._id,
    // Was hardcoded to the site name unconditionally, silently
    // overwriting the real product.brand for every branded product --
    // contradicted both the page's own visible "Brand: ..." row and
    // render.js's bot-rendered JSON-LD for the same URL, which already
    // got this right (see render.js's own comment on this exact fix).
    brand: {
      "@type": "Brand",
      name: product.brand || "Mittal Collections",
    },
    // One Offer per size for a sized product -- exactly what render.js
    // sends bots for the same URL. A single Offer for the selected size
    // here used to replace the bot's offer list once the page rendered,
    // leaving two conflicting Product entities for one URL. Each size's
    // url carries ?size= so it opens on that size (and its price).
    offers:
      product.variants?.length > 1
        ? product.variants.map((variant) => ({
            "@type": "Offer",
            priceCurrency: "INR",
            price: variant.price,
            availability:
              variant.stock > 0
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
            url: `${canonicalUrl}?size=${encodeURIComponent(variant.size)}`,
            sku: `${product._id}-${variant.size}`,
            name: `${isHindi ? product.nameHi : product.name} - ${variant.size}`,
            ...offerTerms,
          }))
        : {
            "@type": "Offer",
            priceCurrency: "INR",
            // displayPrice/displayStock (not the flat product.price/stock,
            // which only mirror the FIRST variant / SUM every variant) so
            // this always matches whatever's actually shown on screen.
            price: displayPrice,
            availability:
              displayStock > 0
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
            url: shareUrl,
            ...offerTerms,
          },
    // No review structured data (aggregateRating / review) on purpose:
    // every published review earns loyalty points, and Google's review
    // snippet guidelines discourage marking up incentivised reviews.
    // Reviews are still shown on the page itself. Owner decision
    // 2026-11-15 (option D).
  };

  // `video` is not a valid schema.org property on Product — it's only
  // defined on CreativeWork-type things, so nesting it inside
  // productJsonLd (as this used to) is silently ignored by Google's
  // parser and unlocks no video-result eligibility at all. A standalone
  // VideoObject block (its own top-level entry in the jsonLd array
  // below) is the correct, documented way to associate a video with the
  // page. No per-video thumbnail/title exists in this data model, so
  // the main product photo/name/description stand in.
  const videoJsonLd = (product.videos || []).map((url) => ({
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: isHindi ? product.nameHi : product.name,
    description: stripHtml(isHindi ? product.descriptionHi || product.description : product.description),
    thumbnailUrl: imgUrl(productImages[0]),
    contentUrl: url,
    uploadDate: product.createdAt,
  }));

  // Driven by isHindi (the URL), same as seoTitle/productJsonLd above --
  // this used to stay English-only regardless of the language toggle
  // (the old convention, back when there was no distinct /hi/ URL for a
  // product to actually be). Now that there is, this must match the
  // page's own real content on that URL, same as CategoryPage.jsx's
  // breadcrumbItemsForSeo. The VISIBLE breadcrumb trail below is
  // unchanged — still toggle-driven via t().
  const categoryUrlPrefix = isHindi ? "/hi" : "";
  const breadcrumbItemsForSeo = [
    { name: isHindi ? "होम" : "Home", path: isHindi ? "/hi" : "/" },
    ...(product.category
      ? [
          {
            name: isHindi ? product.category.nameHi || product.category.name : product.category.name,
            path: `${categoryUrlPrefix}/category/${product.category.slug}`,
          },
        ]
      : []),
    ...(product.subcategories?.[0] && product.category
      ? [
          {
            name: isHindi
              ? product.subcategories[0].nameHi || product.subcategories[0].name
              : product.subcategories[0].name,
            path: `${categoryUrlPrefix}/category/${product.category.slug}/${product.subcategories[0].slug}`,
          },
        ]
      : []),
    { name: isHindi ? product.nameHi : product.name },
  ];

  // Paths use categoryUrlPrefix (isHindi, the URL), not the toggle --
  // CategoryPage.jsx's own breadcrumb already does this. Missing it here
  // was a real, live-reachable bug: a visitor on a /hi/product/ page
  // clicking this breadcrumb landed on the English category URL while
  // the language context stayed stuck at "hi" (the sync-effect's
  // first-load-ref only corrects on the FIRST mount, not on a ref
  // mutation with no re-render) -- a silent mixed-language/wrong-
  // canonical state one click away from every Hindi product page.
  const breadcrumbItems = [
    { name: t("Home", "होम"), path: isHindi ? "/hi" : "/" },
    ...(product.category
      ? [
          {
            name: t(product.category.name, product.category.nameHi),
            path: `${categoryUrlPrefix}/category/${product.category.slug}`,
          },
        ]
      : []),
    ...(product.subcategories?.[0] && product.category
      ? [
          {
            name: t(
              product.subcategories[0].name,
              product.subcategories[0].nameHi,
            ),
            path: `${categoryUrlPrefix}/category/${product.category.slug}/${product.subcategories[0].slug}`,
          },
        ]
      : []),
    { name: t(product.name, product.nameHi) },
  ];

  const specRows = [
    {
      label: t("What's Included", "क्या शामिल है"),
      value: panel ? panel.label : product.whatsIncluded,
    },
    { label: t("Fabric", "फैब्रिक"), value: t(product.fabric, product.fabricHi || product.fabric) },
    { label: t("Size", "साइज़"), value: localizeSize(product.size, language === "hi") },
    { label: t("GSM", "GSM"), value: t(product.gsm, product.gsmHi || product.gsm) },
    {
      label: t("Wash Care", "वॉश केयर"),
      value: t(product.washCare, product.washCareHi || product.washCare),
    },
    { label: t("Brand", "ब्रांड"), value: t(product.brand, product.brandHi || product.brand) },
    {
      label: t("Country of Origin", "मूल देश"),
      value: t(product.countryOfOrigin, product.countryOfOriginHi || product.countryOfOrigin),
    },
  ].filter((row) => row.value);

  const effectiveReturnDays =
    product.returnPeriodDays || defaultReturnPeriodDays;

  const faqJsonLd = faqItems.length > 0 && {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((q) => ({
      "@type": "Question",
      name: q.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: q.answer,
      },
    })),
  };

  return (
    <div className="w-full min-w-0 max-w-6xl mx-auto px-4 py-12">
      <Seo
        title={seoTitle}
        description={
          // Shorter than the old "Buy online, pan-India delivery (24hr
          // in Ghaziabad) - " prefix (53 chars) — that was eating a
          // third of the 160-char budget on every single product before
          // any product-specific content (material, size, features —
          // what actually differentiates one product's snippet from
          // another's) got a chance to show. Price leads the snippet
          // (not buried after it) — live GSC data on this catalog's
          // lower-priced products (₹80-230 towels ranking well, 0% CTR)
          // pointed at price-sensitive shoppers not getting enough of a
          // hook to click; showing the price pre-qualifies the snippet
          // the same way it would on a marketplace listing. Only the
          // local Ghaziabad delivery promise — delivery is limited to
          // eligible Uttar Pradesh PIN codes, so no nationwide claim.
          // Must match client/api/render.js word for word.
          isHindi
            ? product.descriptionHi || product.description
              ? truncateAtWordBoundary(`₹${displayPrice}। गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी। ${stripHtml(product.descriptionHi || product.description)}`)
              : truncateAtWordBoundary(`₹${displayPrice} — ${product.nameHi}, गाजियाबाद के चुनिंदा PIN कोड पर 24 घंटे में डिलीवरी`)
            : product.description
              ? truncateAtWordBoundary(`₹${displayPrice}. 24-hour delivery in selected Ghaziabad PIN codes. ${stripHtml(product.description)}`)
              : truncateAtWordBoundary(`₹${displayPrice} — ${product.name}, 24-hour delivery in selected Ghaziabad PIN codes`)
        }
        image={imgUrl(product.image)}
        url={canonicalUrl}
        ogType="product"
        lang={isHindi ? "hi" : "en"}
        alternateLangs={
          product.nameHi
            ? [
                { lang: "en", url: `${SITE_URL}${productUrl(product, false)}` },
                { lang: "hi", url: `${SITE_URL}${productUrl(product, true)}` },
                { lang: "x-default", url: `${SITE_URL}${productUrl(product, false)}` },
              ]
            : undefined
        }
        jsonLd={[
          productJsonLd,
          buildBreadcrumbJsonLd(breadcrumbItemsForSeo),
          faqJsonLd,
          ...videoJsonLd,
        ]}
      />
      <Breadcrumbs items={breadcrumbItems} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
        {/* Image gallery with zoom */}
        <div
          className={`min-w-0 grid grid-cols-1 gap-3 ${
            hasThumbnails ? "sm:grid-cols-[2fr_1fr]" : ""
          }`}
        >
          <div className="min-w-0">
            <div
              className={`relative overflow-hidden rounded-xl border border-slate-200 bg-white aspect-square ${
                activeMedia?.type === "video" ? "" : "cursor-zoom-in"
              }`}
              onMouseMove={
                activeMedia?.type === "image" && supportsHoverZoom
                  ? handleMouseMove
                  : undefined
              }
              onMouseLeave={
                activeMedia?.type === "image" && supportsHoverZoom
                  ? handleMouseLeave
                  : undefined
              }
              onClick={
                activeMedia?.type === "image" ? openLightbox : undefined
              }
            >
              {activeMedia?.type === "video" ? (
                <video
                  key={activeMedia.url}
                  src={`${imgUrl(activeMedia.url)}`}
                  controls
                  className="w-full h-full object-cover"
                />
              ) : (
                <>
                  {!mainImageLoaded && (
                    <div className="absolute inset-0 bg-slate-100 animate-pulse" />
                  )}

                  <img
                    key={activeMedia?.url}
                    src={`${imgUrl(activeMedia?.url, "w_1600,q_auto,f_auto")}`}
                    srcSet={imgSrcSet(activeMedia?.url, [400, 800, 1200, 1600])}
                    sizes="(min-width: 1024px) 50vw, 100vw"
                    alt={t(product.name, product.nameHi)}
                    style={zoomStyle}
                    onLoad={() => setMainImageLoaded(true)}
                    onError={(e) => {
                      // Reveal the fallback instead of leaving it stuck
                      // behind the loading-pulse placeholder forever —
                      // onLoad never fires for a failed image.
                      setMainImageLoaded(true);
                      handleImageError(e);
                    }}
                    fetchPriority="high"
                    className={`w-full h-full object-cover transition-all duration-300 pointer-events-none ${
                      mainImageLoaded ? "opacity-100" : "opacity-0"
                    }`}
                  />

                  <span className="absolute top-3 right-3 bg-white/90 text-slate-600 rounded-full p-2 shadow">
                    <FaSearchPlus className="text-sm" />
                  </span>
                </>
              )}

              {discount > 0 && (
                <span className="absolute top-3 left-3 bg-red-600 text-white text-xs font-semibold px-2.5 py-1 rounded-full">
                  {t(`${discount}% OFF`, `${discount}% छूट`)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={openLightbox}
              className="w-full text-center text-sm text-blue-600 hover:underline mt-2"
            >
              {t("Click to see full view", "पूरा दृश्य देखने के लिए क्लिक करें")}
            </button>
          </div>

          {hasThumbnails && (
            <div className="min-w-0 grid grid-cols-3 sm:grid-cols-1 gap-3 content-start">
              {visibleThumbs.map((item, index) => {
                const isOverflowTile =
                  index === visibleThumbCount - 1 && overflowCount > 0;

                return (
                  <button
                    key={`${item.url}-${index}`}
                    type="button"
                    onClick={() =>
                      isOverflowTile
                        ? openLightboxAt(visibleThumbCount)
                        : setActiveMediaIndex(index)
                    }
                    className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-colors ${
                      index === activeMediaIndex
                        ? "border-blue-600"
                        : "border-slate-200 hover:border-amber-400"
                    }`}
                  >
                    {item.type === "video" ? (
                      <video
                        src={`${imgUrl(item.url)}`}
                        muted
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={`${imgUrl(item.url, "w_150,q_auto,f_auto")}`}
                        alt={`${t(product.name, product.nameHi)} - photo ${index + 1}`}
                        loading="lazy"
                        onError={handleImageError}
                        className="w-full h-full object-cover"
                      />
                    )}

                    {item.type === "video" && !isOverflowTile && (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <FaPlay className="text-white text-sm drop-shadow" />
                      </span>
                    )}

                    {isOverflowTile && (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-white font-semibold">
                        +{overflowCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Details */}
        <div className="min-w-0">
          <p className="text-sm text-slate-500 mb-1">
            {t(product.category?.name, product.category?.nameHi)}
            {product.subcategories?.length
              ? ` / ${product.subcategories
                  .map((sub) => t(sub.name, sub.nameHi))
                  .join(", ")}`
              : ""}
          </p>

          <h1 className="text-3xl font-bold text-slate-900 mb-1">
            {t(product.name, product.nameHi)}
          </h1>

          {reviewStats.totalReviews > 0 && (
            <div className="flex items-center gap-1 text-amber-500 mb-4">
              <FaStar />
              <span className="text-slate-700 text-sm">
                {reviewStats.averageRating.toFixed(1)} ({reviewStats.totalReviews})
              </span>
            </div>
          )}

          <div className="flex items-center gap-3 mb-4">
            <span className="text-3xl font-bold text-[#2e7d32]">
              ₹{displayPrice}
              {panel && (
                <span className="ml-1.5 text-base font-medium text-slate-600">{panel.perPanel}</span>
              )}
            </span>
            {displayMrp > 0 && (
              <span className="text-sm text-slate-500">
                MRP <span className="text-lg text-slate-400 line-through">₹{displayMrp}</span>{" "}
                {t("(incl. of all taxes)", "(सभी करों सहित)")}
              </span>
            )}
          </div>

          {/* CX-01: a curtain is sold per panel but photographed as a pair;
              the only "1 Curtain Panel" text used to be in the spec table,
              about two screens below this price on a phone. */}
          {panel && (
            <div
              data-testid="curtain-panel-note"
              className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3"
            >
              <p className="text-sm font-bold text-blue-900">{panel.label}</p>
              <p className="mt-0.5 text-sm text-slate-800">{panel.explainer}</p>
            </div>
          )}

          {/* Delivery cost used to be invisible until the cart page --
              shippingSettings was already being fetched on this page
              (see shippingFeeForSeo above, built for JSON-LD only) but
              never shown to the actual shopper, who'd only find out
              whether delivery was free or ₹49+ after adding to cart --
              a classic abandonment trigger (SEO/conversion audit,
              2026-10-20). */}
          {shippingSettings && (
            <p className="text-sm text-slate-600 mb-4">
              {calculateDeliveryFee(displayPrice, shippingSettings) === 0
                ? t("Free delivery on this order", "इस ऑर्डर पर मुफ़्त डिलीवरी")
                : t(
                    `Delivery: ₹${calculateDeliveryFee(displayPrice, shippingSettings)} (free above ₹${shippingSettings.freeShippingThreshold ?? 499})`,
                    `डिलीवरी: ₹${calculateDeliveryFee(displayPrice, shippingSettings)} (₹${shippingSettings.freeShippingThreshold ?? 499} से ऊपर मुफ़्त)`,
                  )}
            </p>
          )}

          {hasVariants && (
            <div className="mb-5">
              <p className="text-sm font-medium text-slate-700 mb-2">
                {t("Size", "साइज़")}:{" "}
                <span className="font-semibold text-slate-900">
                  {localizeSize(selectedVariant?.size, language === "hi")}
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((variant) => (
                  <button
                    key={variant.size}
                    type="button"
                    onClick={() => {
                      setSelectedVariant(variant);
                      setQuantity(1);
                      // The back-in-stock subscription is now per-size
                      // (see subscribeStockAlert's own comment) -- a
                      // submitted/confirmed state from a DIFFERENT size
                      // would otherwise keep showing "we'll email you"
                      // for this size too, even though nothing was ever
                      // subscribed for it.
                      setNotifySubmitted(false);
                    }}
                    disabled={variant.stock <= 0}
                    className={`px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      selectedVariant?.size === variant.size
                        ? "border-blue-700 bg-blue-50 text-blue-700"
                        : variant.stock <= 0
                          ? "border-slate-200 text-slate-300 cursor-not-allowed line-through"
                          : "border-slate-300 text-slate-700 hover:border-blue-400"
                    }`}
                  >
                    {localizeSize(variant.size, language === "hi")}
                  </button>
                ))}
              </div>
            </div>
          )}

          {pointsPreview > 0 && (
            <p className="flex items-center gap-1.5 text-sm text-amber-700 mb-4">
              <FaGift className="text-amber-500" />
              {t(
                `You'll earn ${pointsPreview} loyalty points on this order`,
                `इस ऑर्डर पर आपको ${pointsPreview} लॉयल्टी पॉइंट्स मिलेंगे`,
              )}
            </p>
          )}

          <p
            className={`text-sm font-semibold ${
              viewCount > 0 ? "mb-2" : "mb-4"
            } ${getStockStatus(displayStock, t).className}`}
          >
            {getStockStatus(displayStock, t).label}
          </p>

          {viewCount > 0 && (
            <p className="flex items-center gap-1.5 text-sm text-slate-500 mb-4">
              <FaEye className="text-slate-400" />
              {t(
                `${viewCount} ${viewCount === 1 ? "person" : "people"} viewed this in the last 30 days`,
                `पिछले 30 दिनों में ${viewCount} लोगों ने इसे देखा`,
              )}
            </p>
          )}

          <PincodeChecker
            localDeliveryOnly={product.localDeliveryOnly}
            demandSource="product"
            productId={product._id}
            onStatusChange={setPinCheck}
            enquiry={{
              phone: whatsappPhone,
              source: "product_pin_blocked",
              items: [
                {
                  name: t(product.name, product.nameHi),
                  quantity,
                  url: `${SITE_URL}${productUrl(product, isHindi)}`,
                },
              ],
            }}
          />

          {product.colorVariesNote && (
            <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 mb-4">
              <FaPalette className="text-amber-600 mt-0.5 shrink-0" />
              <p className="text-xs text-amber-800 font-medium">
                {t(product.colorVariesNote, product.colorVariesNoteHi)}
              </p>
            </div>
          )}

          {displayStock <= 0 &&
            (notifySubmitted ? (
              <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-4 py-3 mb-6">
                {t("We'll email you when this is back in stock.", "जब यह फिर से स्टॉक में आएगा तो हम आपको ईमेल करेंगे।")}
              </p>
            ) : (
              <form
                onSubmit={handleNotifySubmit}
                className="flex gap-2 mb-6"
              >
                <input
                  type="email"
                  value={notifyEmail}
                  onChange={(e) => setNotifyEmail(e.target.value)}
                  placeholder={t("Your email", "आपका ईमेल")}
                  required
                  className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="submit"
                  disabled={notifySending}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-sm font-medium disabled:opacity-60"
                >
                  {notifySending ? "..." : t("Notify Me", "मुझे सूचित करें")}
                </button>
              </form>
            ))}

          <div className="mb-6">
            <div
              className={`text-slate-600 leading-relaxed whitespace-pre-line
                [&_p]:mb-3 last:[&_p]:mb-0
                [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-3
                [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-3
                [&_li]:mb-1 ${
                descExpanded || displayDescriptionText.length <= 280
                  ? ""
                  : "line-clamp-4"
              }`}
              dangerouslySetInnerHTML={{
                __html: sanitizeDescriptionHtml(displayDescription),
              }}
            />

            {displayDescriptionText.length > 280 && (
              <button
                type="button"
                onClick={() => setDescExpanded((prev) => !prev)}
                className="text-sm font-medium text-blue-600 hover:underline mt-1.5"
              >
                {descExpanded
                  ? t("Show less", "कम दिखाएं")
                  : t("See more product details", "और प्रोडक्ट विवरण देखें")}
              </button>
            )}
          </div>

          {specRows.length > 0 && (
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 mb-6">
              {specRows.map((row) => (
                <div
                  key={row.label}
                  className="flex px-4 py-2.5 text-sm gap-4"
                >
                  <span className="w-36 shrink-0 text-slate-500">
                    {row.label}
                  </span>
                  <span className="text-slate-800 font-medium">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* The calculator page has real Search Console demand (13+
              "curtain size calculator" query variants) but was only
              linked from the Curtains category page and the Articles
              hub — nowhere a customer actually about to buy a curtain
              would see it. Every curtain product is exactly that
              moment. */}
          {product.category?.slug === "curtains" && (
            <Link
              to="/curtain-size-calculator"
              className="flex items-center gap-2 text-sm text-blue-700 hover:underline mb-6"
            >
              <FaRulerCombined className="shrink-0" />
              {t(
                "Not sure what size you need? Use our Curtain Size Calculator →",
                "साइज़ पक्का नहीं? हमारा कर्टन साइज़ कैलकुलेटर इस्तेमाल करें →",
              )}
            </Link>
          )}

          <div className="flex items-center gap-3 mb-6">
            <span className="text-sm font-medium text-slate-700">{t("Qty:", "मात्रा:")}</span>
            {/* 44px (w-11 h-11) -- the one qty stepper on the site that
                was still ~33x36px; Cart.css and CartDrawer.jsx's own qty
                buttons were already fixed to this exact size (mobile
                usability audit, 2026-10-20). */}
            <div className="flex items-center border border-slate-300 rounded-lg">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(q - 1, 1))}
                className="w-11 h-11 flex items-center justify-center text-slate-600 hover:bg-slate-50"
              >
                −
              </button>
              <span className="px-4 py-1.5 border-x border-slate-300">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => {
                  // displayStock === 0 previously let this compute
                  // Math.min(q + 1, 0) = 0, visibly showing "Qty: 0"
                  // even though Add to Cart is already disabled in that
                  // state — cosmetic but confusing. Also toasts once the
                  // cap is actually reached, matching the same "Only X
                  // in stock" message CartContext's increaseQty already
                  // shows for an item already sitting in the cart.
                  if (displayStock <= 0) return;

                  if (quantity >= displayStock) {
                    toast.error(
                      t(`Only ${displayStock} in stock`, `केवल ${displayStock} स्टॉक में`),
                    );
                    return;
                  }

                  setQuantity((q) => Math.min(q + 1, displayStock));
                }}
                className="w-11 h-11 flex items-center justify-center text-slate-600 hover:bg-slate-50"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex gap-3 mb-3">
            <button
              onClick={handleAddToCart}
              disabled={displayStock <= 0}
              className="flex-1 flex items-center justify-center gap-2 bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-6 py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FaShoppingCart />
              {t(`Add to Cart — ₹${displayPrice * quantity}`, `कार्ट में डालें — ₹${displayPrice * quantity}`)}
            </button>

            <button
              onClick={handleWishlistToggle}
              aria-label={t("Toggle wishlist", "विशलिस्ट टॉगल करें")}
              className={`w-12 h-12 shrink-0 rounded-full border flex items-center justify-center transition-colors ${
                isWishlisted
                  ? "bg-red-50 border-red-200 text-red-600"
                  : "border-slate-300 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <FaHeart />
            </button>

            {/* Touch devices no longer get compare on the product card
                (see ProductCard.css) -- this is their way in. */}
            <button
              onClick={() => toggleCompare(product)}
              aria-label={t("Toggle compare", "तुलना टॉगल करें")}
              aria-pressed={isInCompare(product._id)}
              className={`w-12 h-12 shrink-0 rounded-full border flex items-center justify-center transition-colors ${
                isInCompare(product._id)
                  ? "bg-blue-50 border-blue-200 text-blue-700"
                  : "border-slate-300 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <FaExchangeAlt />
            </button>
          </div>

          <button
            onClick={handleBuyNow}
            disabled={displayStock <= 0}
            className="w-full border-2 border-blue-900 text-blue-900 font-semibold rounded-full px-6 py-3 hover:bg-blue-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t("Buy it now", "अभी खरीदें")}
          </button>

          {whatsappPhone &&
            (displayStock <= 0 ? (
              <button
                type="button"
                disabled
                className="flex items-center justify-center gap-2 w-full bg-slate-200 text-slate-400 font-semibold rounded-full px-6 py-3 mt-3 cursor-not-allowed"
              >
                <FaWhatsapp />
                {pinCheck?.status === "serviceable"
                  ? t("Order on WhatsApp", "WhatsApp पर ऑर्डर करें")
                  : t("Ask on WhatsApp", "WhatsApp पर पूछें")}
              </button>
            ) : (
              <a
                href={
                  pinCheck?.status === "serviceable"
                    ? `https://wa.me/${toWhatsAppNumber(whatsappPhone)}?text=${encodeURIComponent(
                        `Hi, I want to order this product:\n${product.name}${selectedVariant ? ` - Size: ${selectedVariant.size}` : ""} (₹${displayPrice})\n${shareUrl}`,
                      )}`
                    : buildEnquiryUrl({
                        phone: whatsappPhone,
                        pincode: pinCheck?.pincode,
                        items: [
                          {
                            name: t(product.name, product.nameHi),
                            quantity,
                            url: `${SITE_URL}${productUrl(product, isHindi)}`,
                          },
                        ],
                      })
                }
                onClick={
                  pinCheck?.status === "serviceable"
                    ? undefined
                    : () => trackWhatsAppEnquiryClick("product_ask_button")
                }
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full bg-[#25D366] hover:bg-[#1ebe5a] text-white font-semibold rounded-full px-6 py-3 mt-3 transition-colors"
              >
                <FaWhatsapp />
                {pinCheck?.status === "serviceable"
                  ? t("Order on WhatsApp", "WhatsApp पर ऑर्डर करें")
                  : t("Ask on WhatsApp", "WhatsApp पर पूछें")}
              </a>
            ))}

          <BulkEnquiryBox
            kind={bulkKind}
            name={t(product.name, product.nameHi)}
            source={bulkKind === "gifting" ? "bulk_bedsheet" : "bulk_blanket"}
            phone={whatsappPhone}
            url={`${SITE_URL}${productUrl(product, isHindi)}`}
          />

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mt-6 pt-6 border-t border-slate-200">
            {[
              {
                icon: <FaTruck />,
                label: t("Fast Delivery", "तेज़ डिलीवरी"),
              },
              {
                icon: <FaMoneyBillWave />,
                // The ₹50 COD handling charge was only ever revealed at
                // checkout once COD was selected -- a shopper who picked
                // this option expecting it to be free only found out at
                // the last step (SEO/conversion audit, 2026-10-20).
                label: shippingSettings?.codCharge
                  ? t(
                      `Pay on Delivery (+₹${shippingSettings.codCharge})`,
                      `डिलीवरी पर भुगतान (+₹${shippingSettings.codCharge})`,
                    )
                  : t("Pay on Delivery", "डिलीवरी पर भुगतान"),
              },
              product.isReturnable
                ? {
                    icon: <FaUndoAlt />,
                    label: t(`${effectiveReturnDays} days Return`, `${effectiveReturnDays} दिन रिटर्न`),
                  }
                : {
                    icon: <FaBan />,
                    label: t("Non-returnable", "गैर-वापसी योग्य"),
                  },
              {
                icon: <FaLock />,
                label: t("Secure Payment", "सुरक्षित भुगतान"),
              },
              {
                icon: <FaMedal />,
                label: t("100% Genuine", "100% असली"),
              },
              {
                icon: <FaWhatsapp />,
                label: t("WhatsApp Support", "WhatsApp सपोर्ट"),
              },
            ].map((item) => (
              <div
                key={item.label}
                className="flex flex-col items-center text-center gap-1.5"
              >
                <span className="text-lg text-slate-500">{item.icon}</span>
                <span className="text-xs text-slate-600">{item.label}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-4 mt-6">
            <span className="text-sm font-medium text-slate-700">
              {t("Share:", "शेयर करें:")}
            </span>
            {shareLinks.map(({ label, icon: Icon, href }) => (
              <a
                key={label}
                href={href}
                {...(label !== "Email" && {
                  target: "_blank",
                  rel: "noopener noreferrer",
                })}
                aria-label={t(`Share on ${label}`, `${label} पर शेयर करें`)}
                className="w-9 h-9 rounded-full bg-slate-900 hover:bg-amber-500 text-white flex items-center justify-center transition-colors"
              >
                <Icon className="text-sm" />
              </a>
            ))}
          </div>

          <Link
            to="/"
            className="inline-block mt-6 text-sm text-blue-700 hover:underline"
          >
            {t("← Continue Shopping", "← शॉपिंग जारी रखें")}
          </Link>
        </div>
      </div>

      {bundleProducts.length > 0 && (
        <div className="mt-16">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-3xl font-bold text-slate-900">
              {t("Complete the Look", "लुक कम्प्लीट करें")}
            </h2>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => scrollBundle("prev")}
                aria-label={t("Previous products", "पिछले प्रोडक्ट")}
                className="w-9 h-9 rounded-full border border-slate-300 text-slate-500 hover:bg-slate-50 flex items-center justify-center"
              >
                <FaChevronLeft className="text-xs" />
              </button>
              <button
                type="button"
                onClick={() => scrollBundle("next")}
                aria-label={t("Next products", "अगले प्रोडक्ट")}
                className="w-9 h-9 rounded-full border border-blue-900 text-blue-900 hover:bg-blue-50 flex items-center justify-center"
              >
                <FaChevronRight className="text-xs" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 mb-6">
            <FaGift className="text-blue-700 shrink-0" />
            <span className="text-sm text-blue-800">
              {t(
                `Add a ${bundleCategory?.name} to this order and get `,
                `इस ऑर्डर में ${t(bundleCategory?.name, bundleCategory?.nameHi)} जोड़ें और पाएं `,
              )}
              <span className="font-bold">
                {t(`${bundleDiscountPercent}% off`, `${bundleDiscountPercent}% छूट`)}
              </span>{" "}
              {t("automatically at checkout — no code needed.", "चेकआउट पर अपने आप — कोई कोड ज़रूरी नहीं।")}
            </span>
          </div>

          <div
            ref={bundleScrollRef}
            className="flex gap-5 overflow-x-auto scroll-smooth pb-2"
          >
            {bundleProducts.map((bundleProduct) => (
              <div key={bundleProduct._id} className="w-64 shrink-0">
                <ProductCard product={bundleProduct} />
              </div>
            ))}
          </div>
        </div>
      )}

      {relatedProducts.length > 0 && (
        <div className="mt-16" ref={relatedListRef}>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-3xl font-bold text-slate-900">
              {t("You may also like", "आपको ये भी पसंद आ सकते हैं")}
            </h2>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => scrollRelated("prev")}
                aria-label={t("Previous products", "पिछले प्रोडक्ट")}
                className="w-9 h-9 rounded-full border border-slate-300 text-slate-500 hover:bg-slate-50 flex items-center justify-center"
              >
                <FaChevronLeft className="text-xs" />
              </button>
              <button
                type="button"
                onClick={() => scrollRelated("next")}
                aria-label={t("Next products", "अगले प्रोडक्ट")}
                className="w-9 h-9 rounded-full border border-blue-900 text-blue-900 hover:bg-blue-50 flex items-center justify-center"
              >
                <FaChevronRight className="text-xs" />
              </button>
            </div>
          </div>

          <div
            ref={relatedScrollRef}
            className="flex gap-5 overflow-x-auto scroll-smooth pb-2"
          >
            {relatedProducts.map((relatedProduct) => (
              <div key={relatedProduct._id} className="w-64 shrink-0">
                {/* Same list id as the impression (Phase 0 CTR fix). */}
                <ProductCard product={relatedProduct} listId="product_related" />
              </div>
            ))}
          </div>
        </div>
      )}

      <BuyingGuides product={product} isHindi={isHindi} />

      <AutoCompareTable
        mainProduct={product}
        similarProducts={relatedProducts.slice(0, 3)}
        isHindi={isHindi}
      />

      {/* product._id, not the route id: while the next product is loading the
          route id is already the new one but the page still shows the old
          product, which fetched the new reviews/questions twice. */}
      <ProductReviews productId={product._id} onLoaded={setReviewStats} />
      <ProductQuestions productId={product._id} onLoaded={setFaqItems} />

      <RecentlyViewed excludeId={id} />

      {lightboxIndex !== null && (
        <div
          ref={lightboxRef}
          role="dialog"
          aria-modal="true"
          aria-label={t(product?.name, product?.nameHi)}
          tabIndex={-1}
          onClick={closeLightbox}
          className="fixed inset-0 bg-black/90 z-[200] flex items-center justify-center p-4"
        >
          <span className="absolute top-6 left-6 text-white/80 text-sm font-medium">
            {lightboxIndex + 1} / {mediaItems.length}
          </span>

          {mediaItems[lightboxIndex]?.type === "image" && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleLightboxZoom();
              }}
              aria-label={isLightboxZoomed ? t("Zoom out", "ज़ूम आउट") : t("Zoom in", "ज़ूम इन")}
              className="absolute top-6 right-20 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              {isLightboxZoomed ? <FaSearchMinus /> : <FaSearchPlus />}
            </button>
          )}

          <button
            onClick={closeLightbox}
            aria-label={t("Close", "बंद करें")}
            className="absolute top-6 right-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <FaTimes />
          </button>

          {mediaItems.length > 1 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                showPrevImage();
              }}
              aria-label={t("Previous", "पिछला")}
              className="absolute left-4 sm:left-8 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <FaChevronLeft />
            </button>
          )}

          {mediaItems[lightboxIndex]?.type === "video" ? (
            <video
              key={mediaItems[lightboxIndex].url}
              src={`${imgUrl(mediaItems[lightboxIndex].url)}`}
              controls
              autoPlay
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[85vh]"
            />
          ) : (
            <div
              onClick={(e) => e.stopPropagation()}
              className={
                isLightboxZoomed
                  ? "max-w-[92vw] max-h-[85vh] overflow-auto"
                  : "max-w-full max-h-[85vh]"
              }
            >
              <img
                src={`${imgUrl(mediaItems[lightboxIndex]?.url)}`}
                alt={`${t(product.name, product.nameHi)} - ${t("photo", "फ़ोटो")} ${lightboxIndex + 1}`}
                onClick={toggleLightboxZoom}
                onError={handleImageError}
                className={
                  isLightboxZoomed
                    ? "max-w-none cursor-zoom-out"
                    : "max-w-full max-h-[85vh] object-contain cursor-zoom-in"
                }
              />
            </div>
          )}

          {mediaItems.length > 1 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                showNextImage();
              }}
              aria-label={t("Next", "अगला")}
              className="absolute right-4 sm:right-8 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <FaChevronRight />
            </button>
          )}
        </div>
      )}

      {/* No sticky/persistent Add to Cart existed anywhere on mobile --
          the real button sits well below the fold (hero image, gallery,
          title, price, variants, stock line all come first), so a
          scrolling shopper loses the primary action entirely (SEO/
          conversion audit, 2026-10-20). Sits above BottomNav rather than
          replacing it, offset by BottomNav's own real rendered height
          (~49-56px of content: py-2 + text-lg icon + gap-0.5 + 11px
          label) PLUS the identical env(safe-area-inset-bottom) BottomNav
          itself pads with -- a plain bottom-16 (fixed 64px) would have
          undershot that on a notched/home-indicator phone, where
          BottomNav's real height grows well past 64px, and the two bars
          would overlap. It DID reach the WhatsApp/BackToTop round
          buttons at bottom-20 (measured 2026-11-17: the bar spans ~56-121px
          from the bottom), so while this page is mounted both floats are
          lifted above it -- see the has-sticky-buy-bar effect near the top
          and index.css (CX-04). lg:hidden matches ProductDetails'
          own single-column breakpoint (desktop already shows the real
          button inline, already-visible, no fold problem there). */}
      <div className="lg:hidden fixed bottom-[calc(56px+env(safe-area-inset-bottom,0px))] inset-x-0 z-40 bg-white border-t border-slate-200 px-4 py-2.5 flex items-center gap-3 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]">
        {panel ? (
          // CX-01: price + "1 Curtain Panel · <selected size>" -- the size
          // a shopper would add without scrolling to the size buttons.
          <div className="flex flex-col min-w-0 max-w-[48%]">
            <span className="text-lg font-bold text-[#2e7d32] leading-tight">
              ₹{displayPrice}
            </span>
            <span data-testid="sticky-panel-line" className="text-xs font-semibold text-blue-900 leading-snug">
              {panel.stickyLine}
            </span>
          </div>
        ) : (
          <span className="text-lg font-bold text-[#2e7d32] shrink-0">
            ₹{displayPrice}
          </span>
        )}
        <button
          onClick={handleAddToCart}
          disabled={displayStock <= 0}
          className="flex-1 flex items-center justify-center gap-2 bg-blue-900 hover:bg-blue-950 text-white font-semibold rounded-full px-5 py-2.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <FaShoppingCart />
          {t("Add to Cart", "कार्ट में डालें")}
        </button>
      </div>
    </div>
  );
}

export default ProductDetails;

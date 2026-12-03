import { useEffect, useRef, useState } from "react";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa";

import { getProductsByIds } from "../../services/productService";
import { getRecentlyViewed } from "../../utils/recentlyViewed";
import ProductCard from "../ProductCard/ProductCard";
import { useLanguage } from "../../context/LanguageContext";

// listId: homepage section for GA4 item_list_id -- Home.jsx passes
// "home_recently_viewed"; the product page passes nothing (unchanged).
function RecentlyViewed({ excludeId, listId }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const scrollRef = useRef(null);
  const { t } = useLanguage();

  useEffect(() => {
    const load = async () => {
      const ids = getRecentlyViewed().filter((id) => id !== excludeId);

      if (ids.length === 0) {
        setLoading(false);
        return;
      }

      // One call for all of them (PDP audit PR-1), in the remembered
      // order; the server skips hidden, offline and deleted products.
      const res = await getProductsByIds(ids);

      setProducts(res.products.filter((p) => p?.isActive));
      setLoading(false);
    };

    load();
  }, [excludeId]);

  const scroll = (direction) => {
    if (!scrollRef.current) return;

    scrollRef.current.scrollBy({
      left: direction === "next" ? 300 : -300,
      behavior: "smooth",
    });
  };

  if (loading || products.length === 0) return null;

  return (
    <section className="py-12 bg-white" id="recently-viewed">
      <div className="max-w-7xl mx-auto px-4">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl md:text-3xl font-bold text-slate-900">
            {t("Recently Viewed", "हाल ही में देखे गए")}
          </h2>

          <div className="hidden sm:flex items-center gap-2">
            <button
              type="button"
              onClick={() => scroll("prev")}
              aria-label={t("Previous", "पिछला")}
              className="w-9 h-9 rounded-full border border-slate-300 text-slate-500 hover:bg-slate-50 flex items-center justify-center"
            >
              <FaChevronLeft className="text-xs" />
            </button>
            <button
              type="button"
              onClick={() => scroll("next")}
              aria-label={t("Next", "अगला")}
              className="w-9 h-9 rounded-full border border-slate-300 text-slate-500 hover:bg-slate-50 flex items-center justify-center"
            >
              <FaChevronRight className="text-xs" />
            </button>
          </div>
        </div>

        <div
          ref={scrollRef}
          className="flex gap-5 overflow-x-auto scroll-smooth pb-2"
        >
          {products.map((product) => (
            <div key={product._id} className="w-64 shrink-0">
              <ProductCard product={product} listId={listId} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default RecentlyViewed;

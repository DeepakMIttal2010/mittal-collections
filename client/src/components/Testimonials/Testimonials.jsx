import { useEffect, useState } from "react";
import { FaStar, FaQuoteLeft } from "react-icons/fa";

import { getPublicCustomerReviews, getTestimonials } from "../../services/testimonialService";
import { useLanguage } from "../../context/LanguageContext";
import "./Testimonials.css";

// Seconds of scroll per card — keeps the per-card pace roughly constant
// regardless of how many testimonials exist, rather than a fixed total
// duration that would speed up as more get added.
const SECONDS_PER_CARD = 8;
const MIN_DURATION_S = 24;

// Longer texts start shortened, so one review cannot stretch the whole row.
const LONG_TEXT = 220;

function ReviewCard({ item }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const isLong = item.text.length > LONG_TEXT;

  return (
    <div className="testimonial-card bg-white rounded-2xl shadow-sm p-8">
      <FaQuoteLeft className="text-3xl text-amber-500 mb-4" />

      <div className="flex gap-1 text-amber-500 mb-4">
        {[...Array(item.rating)].map((_, i) => (
          <FaStar key={i} />
        ))}
      </div>

      {item.text && (
        <div className="mb-6">
          <p className={`text-slate-600 italic break-words ${isLong && !open ? "line-clamp-6" : ""}`}>"{item.text}"</p>
          {isLong && (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-2 text-sm text-blue-900 underline">
              {open ? t("Show less", "कम दिखाएं") : t("Read more", "और पढ़ें")}
            </button>
          )}
        </div>
      )}

      <h3 className="font-semibold text-slate-800 break-words">{item.name || t("Customer", "ग्राहक")}</h3>
      <span className="text-sm text-slate-500 break-words">{item.place}</span>
    </div>
  );
}

// Two sources: reviews customers sent themselves and agreed to show, then the
// ones added in Admin > Testimonials.
function Testimonials() {
  const [testimonials, setTestimonials] = useState([]);
  const [loading, setLoading] = useState(true);
  const { t } = useLanguage();

  useEffect(() => {
    const loadTestimonials = async () => {
      const [own, data] = await Promise.all([getPublicCustomerReviews(), getTestimonials()]);
      setTestimonials([
        ...own.map((r, i) => ({ key: `review-${i}`, name: r.name, place: r.location, rating: r.rating, text: r.text })),
        ...data.testimonials.map((r) => ({ key: r._id, name: r.name, place: r.city, rating: r.rating, text: r.review || "" })),
      ]);
      setLoading(false);
    };

    loadTestimonials();
  }, []);

  if (loading || testimonials.length === 0) {
    return null;
  }

  // Rendered twice back-to-back so the CSS animation can scroll exactly
  // one set's width (translateX(-50%) of the doubled track) and loop
  // seamlessly — the moment it resets to 0%, the content lines up
  // identically, so the reset is invisible.
  const trackItems = [...testimonials, ...testimonials];
  const durationS = Math.max(testimonials.length * SECONDS_PER_CARD, MIN_DURATION_S);

  return (
    <section className="bg-slate-50 py-20 overflow-hidden">
      <div className="max-w-6xl mx-auto px-4">
        <div className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-bold text-slate-800 mb-3">
            {t("Customer Reviews", "ग्राहकों की राय")}
          </h2>
        </div>
      </div>

      <div className="testimonial-marquee">
        <div
          className="testimonial-marquee-track"
          style={{ animationDuration: `${durationS}s` }}
        >
          {trackItems.map((item, index) => (
            <ReviewCard key={`${item.key}-${index}`} item={item} />
          ))}
        </div>
      </div>
    </section>
  );
}

export default Testimonials;

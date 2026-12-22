import { useEffect, useRef, useState } from "react";

// "Back to top" button for the Accounting Services pages.
// Self-contained on purpose: no code is shared with the shop or the other service sections, so this
// section can move to its own domain without taking anything with it. The label comes from the layout, so this file needs no language context.
const SHOW_AFTER_PX = 400;
const FOCUS_TARGET_ID = "acc-main"; // the layout's <main> (tabIndex -1): where keyboard focus goes after the jump

function AcBackToTop({ label = "Back to top" }) {
  const [visible, setVisible] = useState(false);
  const buttonRef = useRef(null);

  useEffect(() => {
    const update = () => setVisible(window.scrollY > SHOW_AFTER_PX);
    update(); // a page opened already scrolled (anchor link, reload) shows the button straight away
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  if (!visible) return null;

  const goTop = () => {
    // Only a keyboard user (button focused with :focus-visible) needs the focus moved: the button
    // disappears once the page is at the top, and focus would otherwise fall back to <body>.
    const keyboardUser = buttonRef.current?.matches?.(":focus-visible");
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    if (keyboardUser) document.getElementById(FOCUS_TARGET_ID)?.focus({ preventScroll: true });
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={goTop}
      aria-label={label}
      className="acc-back-to-top fixed right-4 sm:right-6 z-50 w-11 h-11 rounded-full bg-amber-600 hover:bg-amber-700 text-white shadow-lg flex items-center justify-center transition-colors"
      style={{ bottom: "max(1.5rem, calc(env(safe-area-inset-bottom) + 1rem))" }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 19V5" />
        <path d="M5 12l7-7 7 7" />
      </svg>
    </button>
  );
}

export default AcBackToTop;

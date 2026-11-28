import { useCallback, useEffect, useRef, useState } from "react";
import { trackViewItemList } from "../utils/analytics";

// Sends one GA4 view_item_list for a product list the first time the list
// scrolls into view (merchandising audit Phase 0). Once per list for the
// life of the page: scrolling away and back, or a re-render, sends nothing
// more. A different listId, or a different resetKey (e.g. the product page
// moving to another product, whose related list keeps the same listId),
// sends again.
//
// Returns a callback ref to put on the list's wrapper element, so it works
// even when the list only appears after a loading skeleton.
// Page-level only -- the homepage and ProductCard are deliberately not
// wired to this (Option a).
export function useListImpression({ listId, listName, products, resetKey = "" }) {
  const [node, setNode] = useState(null);
  const ref = useCallback((element) => setNode(element), []);
  const sentFor = useRef(null);
  const latest = useRef({ listName, products });
  useEffect(() => {
    latest.current = { listName, products };
  }, [listName, products]);
  const hasProducts = Array.isArray(products) && products.length > 0;
  const key = `${listId}|${resetKey}`;

  useEffect(() => {
    if (!node || !listId || !hasProducts || sentFor.current === key) return undefined;

    const send = () => {
      if (sentFor.current === key) return;
      sentFor.current = key;
      trackViewItemList(listId, latest.current.listName, latest.current.products);
    };

    if (typeof IntersectionObserver !== "function") {
      send();
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        send();
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, listId, key, hasProducts]);

  return ref;
}

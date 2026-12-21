"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Plays an entrance once, when the element scrolls into view.
 *
 * Spread the result's `reveal` onto the element as `data-reveal`. It is absent
 * on the server and for visitors who prefer reduced motion, so the content is
 * simply there in both cases.
 */
export function useReveal<T extends Element>(): [RefObject<T | null>, "wait" | "go" | undefined] {
  const ref = useRef<T>(null);
  const [state, setState] = useState<"wait" | "go" | undefined>(undefined);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let first = true;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          // Already on screen when the page opened: leave it alone.
          if (!first) setState("go");
          io.disconnect();
        } else if (first) setState("wait");
        first = false;
      },
      { rootMargin: "0px 0px -18% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, state];
}

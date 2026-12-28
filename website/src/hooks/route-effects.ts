import { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router';

export function useScrollToTop() {
  const { pathname, hash } = useLocation();
  const scrolled = useRef<string>(undefined);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const arrived = scrolled.current !== pathname;
      const target = hash ? document.getElementById(hash.slice(1)) : null;
      if (target) target.scrollIntoView(arrived ? { behavior: 'instant' } : {});
      // A hash change alone keeps the browser's own position.
      else if (arrived) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      scrolled.current = pathname;
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, hash]);
}

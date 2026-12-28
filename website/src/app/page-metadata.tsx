import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router';
import { getMetadataMarkup, isPagePath, notFoundMarkup } from './seo';

/** Swaps the whole prerendered SEO block, so no tag of the previous page survives. */
function replaceHead(markup: string) {
  const comments = [...document.head.childNodes].filter((node) => node.nodeType === 8);
  const start = comments.find((node) => node.nodeValue?.trim() === 'SEO_START');
  const end = comments.find((node) => node.nodeValue?.trim() === 'SEO_END');
  if (!start || !end) return;
  const range = document.createRange();
  range.setStartBefore(start);
  range.setEndAfter(end);
  range.deleteContents();
  range.insertNode(range.createContextualFragment(markup));
}

export function PageMetadata() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    const path = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    replaceHead(isPagePath(path) ? getMetadataMarkup(path) : notFoundMarkup());
  }, [pathname]);
  return null;
}

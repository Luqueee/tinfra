import { docsPages } from 'virtual:docs';
import {
  canonicalPath,
  internalPath,
  isPagePath as isSeoPagePath,
  markdownUrl,
  metadataMarkup,
  notFoundMarkup,
  pageUrl,
} from '../lib/seo';
import type { PagePath } from '../lib/seo';

export { canonicalPath, docsPages, internalPath, markdownUrl, notFoundMarkup, pageUrl };
export type { PagePath };

export function isPagePath(path: string): path is PagePath {
  return isSeoPagePath(path, docsPages);
}

export function getMetadataMarkup(path: PagePath) {
  return metadataMarkup(path, docsPages);
}

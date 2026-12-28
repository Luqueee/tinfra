import type { DocsLibrary } from '../data/docs';

export type DocsPage = {
  library: DocsLibrary;
  path: `/docs/${string}`;
  title: string;
  /** Full `<title>` when the sidebar title is too short to stand alone in search results. */
  seoTitle?: string;
  description: string;
  group: string;
  order: number;
  /** Which per-language agent files list the page; omitted means all of them. */
  languages?: string[];
  content: string;
};

declare global {
  interface VirtualModules {
    docsPages: DocsPage[];
  }
}

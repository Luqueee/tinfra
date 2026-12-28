import { libraryKeys, type DocsLibrary } from '../../data/docs';
import type { DocsPage } from '../../types/docs-page';

/** Matches grouped by library, the current one first, title matches before the rest. */
export function searchPages(pages: DocsPage[], current: DocsLibrary, needle: string) {
  const matches = pages.filter((page) =>
    `${page.title} ${page.description} ${page.group}`.toLowerCase().includes(needle),
  );
  const inTitle = (page: DocsPage) => Number(page.title.toLowerCase().includes(needle));
  const groups = libraryKeys
    .toSorted((left, right) => Number(right === current) - Number(left === current))
    .map((library) => ({
      library,
      pages: matches
        .filter((page) => page.library === library)
        .toSorted((left, right) => inTitle(right) - inTitle(left)),
    }))
    .filter((group) => group.pages.length);
  return { groups, results: groups.flatMap((group) => group.pages) };
}

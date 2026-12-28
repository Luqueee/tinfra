import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { libraryKeys } from '../data/docs';
import { withRelease } from '../lib/release';
import type { DocsPage } from '../types/docs-page';
import { expandFences } from './docs-examples';
import { fail, parsePage } from './docs-page';
import { virtualContent } from './virtual-content';

type SourcePage = { file: string; page: DocsPage };

// Code samples may mention links that are not links.
function internalLinks(markdown: string) {
  const prose = markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1/gm, '')
    .replace(/`[^`\n]*`/g, '');
  return Array.from(
    prose.matchAll(/(?:\]\(|^ {0,3}\[[^\]]+\]:)\s*<?(\/docs(?:[/#?][^\s)>]*)?)(?=[\s)>]|$)/gm),
    (match) => match[1],
  );
}

async function markdownFiles(directory: string) {
  try {
    const entries = await readdir(directory, { recursive: true });
    return entries
      .map((entry) => entry.split(path.sep).join('/'))
      .filter((entry) => entry.endsWith('.md'))
      .toSorted();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

function checkPages(pages: SourcePage[]) {
  const paths = new Set(['/docs', ...pages.map(({ page }) => page.path)]);
  const orders = new Map<string, string>();
  for (const { file, page } of pages) {
    const key = `${page.library} ${page.order}`;
    const previousFile = orders.get(key);
    if (previousFile) fail(file, `duplicate order ${page.order} also used by ${previousFile}`);
    orders.set(key, file);
    // The library tabs link to the introduction.
    if (!paths.has(`/docs/${page.library}`)) fail(file, `${page.library}/index.md is missing`);
    for (const link of internalLinks(page.content)) {
      // Generated files such as llms.txt are checked by scripts/check-site.mjs.
      if (/\.[a-z]+$/.test(link)) continue;
      if (!paths.has(link.split(/[#?]/)[0])) fail(file, `link "${link}" points to no page`);
    }
  }
}

async function readPages(contentDirectory: string, examples: string): Promise<DocsPage[]> {
  const files = await markdownFiles(contentDirectory);
  const pages = await Promise.all(
    files.map(async (file) => {
      const page = parsePage(
        file,
        withRelease(await readFile(path.join(contentDirectory, file), 'utf8')),
      );
      page.content = expandFences(file, page.content, examples);
      return { file, page };
    }),
  );
  checkPages(pages);
  return pages
    .map(({ page }) => page)
    .toSorted(
      (left, right) =>
        libraryKeys.indexOf(left.library) - libraryKeys.indexOf(right.library) ||
        left.order - right.order,
    );
}

export function docsContent() {
  return virtualContent(
    'docs',
    async (directory) =>
      `export const docsPages = ${JSON.stringify(await readPages(directory, path.join(directory, '../examples')))};`,
    ['examples'],
  );
}

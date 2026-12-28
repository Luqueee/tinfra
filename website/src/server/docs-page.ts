import matter from 'gray-matter';
import { docsRoot, libraryKeys } from '../data/docs';
import { tabKinds } from '../lib/fences';
import type { DocsPage } from '../types/docs-page';

const allowedFields = new Set(['title', 'seoTitle', 'description', 'group', 'order', 'languages']);
const languageNames = tabKinds.language.map((name) => name.toLowerCase());
const validSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Tinfra pages live at the site root, next to these other routes and redirects.
const reservedRootSlugs = ['docs', 'nestlet', 'projects', 'tinfra'];

type Frontmatter = Record<string, unknown>;

export function fail(file: string, message: string): never {
  throw new Error(`Invalid docs page ${file}: ${message}`);
}

function parsePath(file: string) {
  const [directory, ...segments] = file.slice(0, -'.md'.length).split('/');
  const library = libraryKeys.find((key) => key === directory);
  if (!library || !segments.length) fail(file, `must be inside ${libraryKeys.join('/ or ')}/`);
  if (segments.some((segment) => !validSlug.test(segment))) {
    fail(file, 'path must use lowercase slugs with numbers and single hyphens only');
  }
  if (library === 'tinfra' && reservedRootSlugs.includes(segments[0])) {
    fail(file, `"${segments[0]}" is reserved at the site root`);
  }
  const slug = segments.join('/');
  const root = docsRoot(library);
  const path: DocsPage['path'] = slug === 'index' ? root : `${root === '/' ? '' : root}/${slug}`;
  return { library, path };
}

function parseMatter(file: string, source: string) {
  try {
    return matter(source);
  } catch (error) {
    return fail(
      file,
      `could not parse frontmatter (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

function requiredString(file: string, frontmatter: Frontmatter, key: string) {
  const value = frontmatter[key];
  if (typeof value !== 'string' || value.trim() === '')
    fail(file, `"${key}" must be a non-empty string`);
  return value.trim();
}

function parseOrder(file: string, { order }: Frontmatter) {
  if (typeof order !== 'number' || !Number.isInteger(order))
    fail(file, '"order" must be an integer');
  return order;
}

const isLanguageList = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((name: unknown) => typeof name === 'string' && languageNames.includes(name));

function parseLanguages(file: string, { languages }: Frontmatter) {
  if (languages === undefined || isLanguageList(languages)) return languages;
  return fail(file, `"languages" must be a non-empty list of ${languageNames.join(', ')}`);
}

export function parsePage(file: string, source: string): DocsPage {
  const location = parsePath(file);
  const parsed = parseMatter(file, source);
  const frontmatter: Frontmatter = parsed.data;
  for (const key of Object.keys(frontmatter)) {
    if (!allowedFields.has(key)) fail(file, `unknown frontmatter field "${key}"`);
  }
  const order = parseOrder(file, frontmatter);
  const languages = parseLanguages(file, frontmatter);
  const content = parsed.content.trim();
  if (!content) fail(file, 'Markdown content must not be empty');
  const field = (key: string) => requiredString(file, frontmatter, key);
  return {
    ...location,
    title: field('title'),
    seoTitle: frontmatter.seoTitle === undefined ? undefined : field('seoTitle'),
    description: field('description'),
    group: field('group'),
    order,
    languages,
    content,
  };
}

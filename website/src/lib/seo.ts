import { projects } from '../data/projects';
import { docsLibraries, docsRoot } from '../data/docs';
import type { DocsPage } from '../types/docs-page';

export const siteUrl = 'https://tinfra.dev';
export const siteName = 'Tinfra & Nestlet';
export const socialImage = `${siteUrl}/social.png`;

const author = {
  '@type': 'Person',
  '@id': 'https://luqueee.dev/#person',
  name: 'Adrià Cabrera',
  url: 'https://luqueee.dev',
};

export type PagePath = `/${string}`;
export type PageMetadata = { title: string; description: string };

/** The page path of a URL pathname: no trailing slash, except the root. */
export const internalPath = (pathname: string) => pathname.replace(/(.)\/$/, '$1');

export const pages: Record<string, PageMetadata> = Object.fromEntries(
  projects.map((project) => [
    project.path,
    { title: project.seoTitle, description: project.articleDescription },
  ]),
);

export function pageMetadata(path: PagePath, docs: readonly DocsPage[] = []): PageMetadata {
  const doc = docs.find((item) => path === item.path);
  if (!doc) return pages[path];
  const library = docsLibraries[doc.library].name;
  const title =
    doc.library === 'tinfra' ? `${doc.title} | ${library}` : `${doc.title} — ${library} docs`;
  return { title: doc.seoTitle ?? title, description: doc.description };
}

export function isPagePath(path: string, docs: readonly DocsPage[] = []): path is PagePath {
  return Object.hasOwn(pages, path) || docs.some((doc) => path === doc.path);
}

/** The one form every internal URL takes: a trailing slash, except on files. */
export function canonicalPath(href: string) {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const [, path = '', suffix = ''] = /^([^?#]*)(.*)$/.exec(href) ?? [];
  return path.endsWith('/') || /\.[a-z0-9]+$/i.test(path) ? href : `${path}/${suffix}`;
}

export function pageUrl(path: PagePath) {
  return `${siteUrl}${canonicalPath(path)}`;
}

/** Every page has a Markdown copy next to its HTML. */
export function markdownUrl(path: PagePath) {
  return `${pageUrl(path)}index.md`;
}

function breadcrumbs(...items: [string, PagePath][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: pageUrl(path),
    })),
  };
}

const website = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${siteUrl}/#website`,
  name: siteName,
  url: `${siteUrl}/`,
  inLanguage: 'en',
  publisher: author,
};

function docData(doc: DocsPage, { description }: PageMetadata) {
  const library = docsRoot(doc.library);
  const { name, software } = docsLibraries[doc.library];
  const url = pageUrl(doc.path);
  return [
    ...(doc.path === library ? [website] : []),
    {
      '@context': 'https://schema.org',
      '@id': `${url}#article`,
      headline: doc.title,
      description,
      inLanguage: 'en',
      url,
      mainEntityOfPage: url,
      image: socialImage,
      author,
      '@type': 'TechArticle',
      isPartOf: { '@id': `${siteUrl}/#website` },
      about:
        doc.path === library
          ? software
          : {
              '@type': software['@type'],
              '@id': software['@id'],
              name: software.name,
              codeRepository: software.codeRepository,
            },
    },
    breadcrumbs(
      [`${name} docs`, library],
      ...(doc.path === library ? [] : [[doc.title, doc.path] satisfies [string, PagePath]]),
    ),
  ];
}

export function structuredData(path: PagePath, docs: readonly DocsPage[] = []) {
  const doc = docs.find((item) => path === item.path);
  if (doc) return docData(doc, pageMetadata(path, docs));
  const project = projects.find((item) => item.path === path);
  if (!project) return [];
  return [
    { '@context': 'https://schema.org', ...docsLibraries[project.slug].software, author },
    breadcrumbs([`${project.name} docs`, docsRoot(project.slug)], [project.name, project.path]),
  ];
}

function escapeAttribute(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function markup(tags: string[]) {
  return `<!-- SEO_START -->\n    ${tags.join('\n    ')}\n    <!-- SEO_END -->`;
}

export function notFoundMarkup() {
  return markup([
    `<title>Page not found — ${escapeAttribute(siteName)}</title>`,
    '<meta name="description" content="This page does not exist." />',
    '<meta name="robots" content="noindex" />',
  ]);
}

export function metadataMarkup(path: PagePath, docs: readonly DocsPage[] = []) {
  const { title, description } = pageMetadata(path, docs);
  return markup([
    `<title>${escapeAttribute(title)}</title>`,
    `<meta name="description" content="${escapeAttribute(description)}" />`,
    `<link rel="canonical" href="${pageUrl(path)}" />`,
    '<meta name="robots" content="index, follow" />',
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="${escapeAttribute(siteName)}" />`,
    '<meta property="og:locale" content="en_US" />',
    `<meta property="og:title" content="${escapeAttribute(title)}" />`,
    `<meta property="og:description" content="${escapeAttribute(description)}" />`,
    `<meta property="og:url" content="${pageUrl(path)}" />`,
    `<meta property="og:image" content="${socialImage}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="Tinfra and Nestlet documentation" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeAttribute(title)}" />`,
    `<meta name="twitter:description" content="${escapeAttribute(description)}" />`,
    `<meta name="twitter:image" content="${socialImage}" />`,
    `<script type="application/ld+json">${JSON.stringify(structuredData(path, docs)).replaceAll('<', '\\u003c')}</script>`,
    `<link rel="alternate" type="text/markdown" href="${markdownUrl(path)}" />`,
  ]);
}

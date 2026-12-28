import { createElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { publicationFiles } from '../app/publications';
import { pageRoutes } from '../app/routes';
import { canonicalPath, getMetadataMarkup, notFoundMarkup, pageUrl } from '../app/seo';
import { SiteLayout } from '../app/site-layout';
import { NotFound } from '../pages/not-found';

type Page = { file: string; location: string; head: string; element: ReactElement };

function renderPage(template: string, { location, head, element }: Page) {
  const body = renderToString(
    createElement(StaticRouter, { location }, createElement(SiteLayout, null, element)),
  );
  const html = template
    .replace(/<!-- SEO_START -->[\s\S]*?<!-- SEO_END -->/, () => head)
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
  if (html === template || !html.includes(`<div id="root">${body}</div>`))
    throw new Error(`Prerender failed for ${location}`);
  return html;
}

// For static hosts; Vercel answers `/` with the redirect in vercel.json.
const rootRedirect = `<!doctype html><title>Tinfra docs</title><link rel="canonical" href="${pageUrl('/docs/tinfra')}"><meta http-equiv="refresh" content="0; url=/docs/tinfra/"><a href="/docs/tinfra/">Tinfra docs</a>`;

/** Every generated file of the site, keyed by its path under `dist/`. */
export function renderSite(template: string): [string, string][] {
  const pages: Page[] = pageRoutes.map(({ path, element }) => ({
    file: `${canonicalPath(path).slice(1)}index.html`,
    location: canonicalPath(path),
    head: getMetadataMarkup(path),
    element,
  }));
  // Vercel serves 404.html, with status 404, for any URL without a file.
  pages.push({
    file: '404.html',
    location: '/404/',
    head: notFoundMarkup(),
    element: createElement(NotFound),
  });
  return [
    ['index.html', rootRedirect],
    ...pages.map((page): [string, string] => [page.file, renderPage(template, page)]),
    ...Object.entries(publicationFiles(pageRoutes.map(({ path }) => path))),
  ];
}

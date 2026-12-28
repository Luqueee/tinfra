import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parse, type HTMLElement } from 'node-html-parser';

const origin = 'https://tinfra.dev';
const read = (file: string) => readFileSync(`dist/${file}`, 'utf8');
const sitemap = read('sitemap.xml');
const urls = new Set([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]));
const titles = new Set<string>();
const ids = new Map<string, Set<string>>();
const links = new Map<string, string>();
const index = read('llms.txt');
const full = read('llms-full.txt');
assert.ok(read('robots.txt').includes(`Sitemap: ${origin}/sitemap.xml`));

const attribute = (doc: HTMLElement, selector: string, name = 'content') =>
  doc.querySelector(selector)?.getAttribute(name);

function pagePath(file: string) {
  const slug = file.replace(/(\/index)?\.md$/, '').replace(/^docs\/(?:tinfra(?:\/|$))?/, '');
  return slug ? `${slug}/` : '';
}

function checkBreadcrumb(crumb: unknown, expected: string, message: string) {
  assert.ok(typeof crumb === 'object' && crumb !== null && 'item' in crumb, message);
  assert.equal(crumb.item, expected, message);
}

/** The first breadcrumb is the library root, the last one the page itself. */
function checkBreadcrumbs(data: unknown, path: string) {
  const url = `${origin}/${path}`;
  const root = /^(projects\/)?nestlet\//.test(path) ? `${origin}/nestlet/` : `${origin}/`;
  assert.ok(Array.isArray(data), `JSON-LD is not a list: ${url}`);
  const entries: unknown[] = data;
  const trail = entries.find(
    (entry) =>
      typeof entry === 'object' &&
      entry !== null &&
      '@type' in entry &&
      entry['@type'] === 'BreadcrumbList',
  );
  assert.ok(
    typeof trail === 'object' && trail !== null && 'itemListElement' in trail,
    `Missing breadcrumbs: ${url}`,
  );
  assert.ok(Array.isArray(trail.itemListElement), `Invalid breadcrumbs: ${url}`);
  const items: unknown[] = trail.itemListElement;
  checkBreadcrumb(items[0], root, `Wrong breadcrumb root: ${url}`);
  checkBreadcrumb(items.at(-1), url, `Wrong last breadcrumb: ${url}`);
}

function checkHead(doc: HTMLElement, path: string) {
  const url = `${origin}/${path}`;
  const title = doc.querySelector('title')?.text;
  assert.ok(title && !titles.has(title), `Missing or repeated title: ${title} at ${path}`);
  titles.add(title);
  assert.equal(doc.querySelectorAll('h1').length, 1, path);
  assert.equal(attribute(doc, 'link[rel=canonical]', 'href'), url, path);
  assert.equal(attribute(doc, 'link[rel=alternate]', 'href'), `${url}index.md`, path);
  assert.ok(attribute(doc, 'meta[name=description]'), path);
  assert.equal(attribute(doc, 'meta[name=robots]'), 'index, follow', path);
  assert.equal(attribute(doc, 'meta[property="og:url"]'), url, path);
  const script = doc.querySelector("script[type='application/ld+json']");
  assert.ok(script, `Missing JSON-LD: ${url}`);
  const data: unknown = JSON.parse(script.text);
  checkBreadcrumbs(data, path);
}

function checkMarkdown(path: string) {
  const url = `${origin}/${path}`;
  const md = read(`${path}index.md`);
  assert.doesNotMatch(
    md,
    /^\[(tinfra|nestlet)-(demo|diagram):|\{\{tinfraVersion\}\}|luqueee\.dev\/(docs|projects\/(tinfra|nestlet))/m,
    path,
  );
  assert.ok(md.includes(`\nSource: ${url}  \n`), path);
  assert.ok(index.includes(`${url}index.md`), `Missing from llms.txt: ${url}`);
  assert.ok(full.includes(md.trim()), `Missing from llms-full.txt: ${url}`);
}

function collectLinks(doc: HTMLElement, url: string) {
  ids.set(url, new Set(doc.querySelectorAll('[id]').map((node) => node.id)));
  for (const link of doc.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href');
    assert.ok(href !== undefined, `Unreadable link: ${url}`);
    assert.ok(!href.startsWith(origin), `Absolute in-page link: ${url} → ${href}`);
    const target = new URL(href, url);
    if (target.origin === origin) links.set(target.href, url);
  }
}

function checkPage(path: string) {
  const url = `${origin}/${path}`;
  const doc = parse(read(`${path}index.html`));
  checkHead(doc, path);
  assert.ok(urls.delete(url), `Missing sitemap entry: ${url}`);
  checkMarkdown(path);
  collectLinks(doc, url);
}

function checkSection(section: string) {
  for (const file of readdirSync(`content/${section}`, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.md')) checkPage(pagePath(`${section}/${file}`));
  }
}

function checkLink(href: string, source: string) {
  const target = new URL(href);
  const page = ids.get(`${origin}${target.pathname}`);
  const anchor = decodeURIComponent(target.hash.slice(1));
  if (page) assert.ok(!anchor || page.has(anchor), `Broken fragment: ${source} → ${href}`);
  else
    assert.ok(
      !target.pathname.endsWith('/') && existsSync(`dist${target.pathname}`),
      `Broken link: ${source} → ${href}`,
    );
}

assert.doesNotMatch(read('index.html'), /http-equiv="refresh"/i);
assert.doesNotMatch(`${index}\n${full}`, /https:\/\/tinfra\.dev\/docs\//);
const notFound = read('404.html');
assert.ok(notFound.includes('<meta name="robots" content="noindex" />'), '404 must be noindex');
assert.doesNotMatch(notFound, /rel="canonical"|application\/ld\+json/, '404 claims a page');
// Client navigation replaces the head between these markers.
for (const html of [notFound, read('index.html')])
  assert.match(html, /<!-- SEO_START -->[\s\S]*<!-- SEO_END -->[\s\S]*<\/head>/);
checkSection('docs');
checkSection('projects');
assert.deepEqual([...urls], []);
for (const [href, source] of links) checkLink(href, source);
for (const path of ['tinfra', 'nestlet', 'nestlet/typescript', 'nestlet/python', 'nestlet/go']) {
  const base = `${path}/llms`;
  assert.doesNotMatch(read(`${base}.txt`), /https:\/\/tinfra\.dev\/docs\//);
  assert.ok(read(`${base}.txt`).includes(`${origin}/${base}-full.txt`), path);
  assert.ok(read(`${base}-full.txt`).includes('```'), path);
}
console.log(`Checked ${titles.size} static pages and ${links.size} internal destinations.`);

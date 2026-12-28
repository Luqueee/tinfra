import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parse } from 'node-html-parser';

const origin = 'https://tinfra.dev';
const read = (file) => readFileSync(`dist/${file}`, 'utf8');
const sitemap = read('sitemap.xml');
const urls = new Set([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]));
const titles = new Set();
/** @type {Map<string, Set<string>>} */
const ids = new Map();
/** @type {Map<string, string>} */
const links = new Map();
const index = read('llms.txt');
const full = read('llms-full.txt');
assert.ok(read('robots.txt').includes(`Sitemap: ${origin}/sitemap.xml`));

/** @param {string} path */
function checkPage(path) {
  const url = `${origin}/${path}`;
  const doc = parse(read(`${path}index.html`));
  const title = doc.querySelector('title')?.text;
  assert.ok(title && !titles.has(title), `Missing or repeated title: ${title} at ${path}`);
  titles.add(title);
  assert.equal(doc.querySelectorAll('h1').length, 1, path);
  assert.equal(doc.querySelector('link[rel=canonical]')?.getAttribute('href'), url, path);
  assert.equal(
    doc.querySelector('link[rel=alternate]')?.getAttribute('href'),
    `${url}index.md`,
    path,
  );
  assert.ok(doc.querySelector('meta[name=description]')?.getAttribute('content'), path);
  const robots = doc.querySelector('meta[name=robots]')?.getAttribute('content');
  assert.equal(robots, 'index, follow', path);
  assert.equal(doc.querySelector('meta[property="og:url"]')?.getAttribute('content'), url, path);
  assert.ok(JSON.parse(doc.querySelector("script[type='application/ld+json']").text).length, path);
  assert.ok(urls.delete(url), `Missing sitemap entry: ${url}`);
  const md = read(`${path}index.md`);
  assert.doesNotMatch(
    md,
    /^\[(tinfra|nestlet)-(demo|diagram):|\{\{tinfraVersion\}\}|luqueee\.dev\/(docs|projects\/(tinfra|nestlet))/m,
    path,
  );
  assert.ok(index.includes(`${url}index.md`), `Missing from llms.txt: ${url}`);
  assert.ok(full.includes(md.trim()), `Missing from llms-full.txt: ${url}`);
  ids.set(url, new Set(doc.querySelectorAll('[id]').map((node) => node.id)));
  for (const link of doc.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href');
    assert.ok(!href.startsWith(origin), `Absolute in-page link: ${url} → ${href}`);
    const target = new URL(href, url);
    if (target.origin === origin) links.set(target.href, url);
  }
}

assert.ok(read('index.html').includes('url=/docs/tinfra/'));
const notFound = read('404.html');
assert.ok(notFound.includes('<meta name="robots" content="noindex" />'), '404 must be noindex');
assert.doesNotMatch(notFound, /rel="canonical"|application\/ld\+json/, '404 claims a page');
// Client navigation replaces the head between these markers.
for (const html of [notFound, read('docs/tinfra/index.html')])
  assert.match(html, /<!-- SEO_START -->[\s\S]*<!-- SEO_END -->[\s\S]*<\/head>/);
for (const section of ['docs', 'projects']) {
  for (const file of readdirSync(`content/${section}`, { recursive: true })) {
    if (file.endsWith('.md')) checkPage(`${section}/${file.replace(/(\/index)?\.md$/, '')}/`);
  }
}
assert.deepEqual([...urls], []);
for (const [href, source] of links) {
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
for (const path of ['tinfra', 'nestlet', 'nestlet/typescript', 'nestlet/python', 'nestlet/go']) {
  const base = `docs/${path}/llms`;
  assert.ok(read(`${base}.txt`).includes(`${origin}/${base}-full.txt`), path);
  assert.ok(read(`${base}-full.txt`).includes('```'), path);
}
console.log(`Checked ${titles.size} static pages and ${links.size} internal destinations.`);

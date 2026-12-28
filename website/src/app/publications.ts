import { demos } from 'virtual:demos';
import { articles } from '../data/articles';
import { demoKey, demoMarkdown, demoMarker } from '../lib/demos';
import { plainTabs } from '../lib/fences';
import { withRelease } from '../lib/release';
import { docsLibraries, libraryKeys, type DocsLibrary } from '../data/docs';
import { projects } from '../data/projects';
import { nestletIntro } from '../data/nestlet-intro';
import { siteName, siteUrl } from '../lib/seo';
import { canonicalPath, docsPages, markdownUrl, pageUrl, type PagePath } from './seo';

type Publication = {
  path: PagePath;
  title: string;
  description: string;
  markdown: string;
  group?: string;
};

// Hand-written introduction of a library's llms.txt: content/llms/<library>.md.
const preambles = import.meta.glob<string>('../../content/llms/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

// Code is matched first and kept as written, so links inside samples are not rewritten.
const codeOrLink =
  /(^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\2|`[^`\n]*`)|(\]\(<?|^ {0,3}\[[^\]\n]+\]:[ \t]*<?)([^\s)>]+)/gm;

function absolute(markdown: string, path: PagePath, language?: string) {
  return (
    plainTabs(markdown, language)
      .replace(codeOrLink, (match, ...groups: (string | undefined)[]) => {
        const [code, , opening, href = ''] = groups;
        if (code) return match;
        return `${opening}${new URL(canonicalPath(href), pageUrl(path))}`;
      })
      // Preserve filenames and output labels without the web renderer's line-highlighting syntax.
      .replace(
        /^```(\w+) title="([^"]+)"(?: \{[\d,-]+\})?$/gm,
        (_, lang: string, label: string) =>
          `${label === 'Terminal' ? '' : `**${label}**\n\n`}\`\`\`${lang}`,
      )
      // Diagrams are drawn by the site; the copy points to where they can be seen.
      .replace(/^\[[a-z]+-diagram:[a-z-]+\]$/gm, `*[Diagram on the web page](${pageUrl(path)})*`)
      // Demos come from the same data as the component on the page.
      .replace(new RegExp(demoMarker, 'gm'), (_, library: string, id: string) => {
        const demo = demos[demoKey(library, id)];
        if (!demo) throw new Error(`${path}: unknown ${library} demo "${id}"`);
        return demoMarkdown(demo, language);
      })
  );
}

type Source = {
  path: PagePath;
  title: string;
  description: string;
  content: string;
  details?: string[];
  language?: string;
};

function publication({
  path,
  title,
  description,
  content,
  details = [],
  language,
}: Source): Publication {
  const header = [
    `# ${title}`,
    `> ${description}`,
    [`Source: ${pageUrl(path)}`, ...details].join('  \n'),
  ];
  return {
    path,
    title,
    description,
    markdown: `${[...header, absolute(content.trim(), path, language)].join('\n\n')}\n`,
  };
}

/** A library's pages, or only those for one language with its tab groups reduced to it. */
const libraryItems = (library: DocsLibrary, key?: string) =>
  docsPages
    .filter(
      (page) =>
        page.library === library && (!key || !page.languages || page.languages.includes(key)),
    )
    .map((page) => ({
      ...publication({
        ...page,
        details: [`Library: ${docsLibraries[library].name}`],
        language: key && docsLibraries[library].languages?.[key],
      }),
      group: page.group,
    }));

const docs = libraryKeys
  .map((library) => ({
    library,
    name: `${docsLibraries[library].name} docs`,
    items: libraryItems(library),
  }))
  .filter(({ items }) => items.length);

const sections = [
  ...docs,
  {
    name: 'Projects',
    items: projects.map((project) =>
      publication({
        path: project.path,
        title: project.name,
        description: project.articleDescription,
        content: `${nestletIntro}\n${articles[project.slug]}`,
        details: [
          `Repository: ${project.repository}`,
          `${project.websiteLabel}: ${siteUrl}${project.website}`,
        ],
      }),
    ),
  },
];

const full = (items: Publication[]) => items.map((item) => item.markdown).join('\n---\n\n');

const link = ({ path, title, description }: Publication) =>
  `- [${title}](${markdownUrl(path)}): ${description}`;

/** `llms.txt` of a library, or of one of its languages under `docs/<library>/<language>/`. */
function libraryIndex({ library, name, items }: (typeof docs)[number], key?: string) {
  const { name: title, languages = {}, repository } = docsLibraries[library];
  const language = key && languages[key];
  const base = `${siteUrl}/docs/${library}/${key ? `${key}/` : ''}`;
  const written = preambles[`../../content/llms/${library}.md`];
  let preamble = written
    ? absolute(withRelease(written.trim()), `/docs/${library}`)
    : `# ${title}\n\n> Documentation of ${title}. Each link is a Markdown copy of a page.`;
  if (language) preamble = preamble.replace(/^# .*/, `# ${title} for ${language}`);
  const groups = [...new Set(items.map((item) => item.group))];
  const optional = [
    `- [Full text](${base}llms-full.txt): ${language ? `these pages in one file, with code tabs in ${language} only` : `all ${name} in one file`}`,
    ...Object.entries(languages)
      .filter(([other]) => other !== key)
      .map(
        ([other, label]) =>
          `- [${label} index](${siteUrl}/docs/${library}/${other}/llms.txt): only the pages and code for ${label}`,
      ),
    ...(key
      ? [`- [All languages](${siteUrl}/docs/${library}/llms.txt): every page of the ${name}`]
      : []),
    `- [Source repository](${repository}): code, examples and issues`,
  ];
  return (
    [
      preamble,
      ...groups.map(
        (group) =>
          `## ${group}\n\n${items
            .filter((item) => item.group === group)
            .map(link)
            .join('\n')}`,
      ),
      `## Optional\n\n${optional.join('\n')}`,
    ].join('\n\n') + '\n'
  );
}

function languageFiles(section: (typeof docs)[number]) {
  return Object.keys(docsLibraries[section.library].languages ?? {}).flatMap<[string, string]>(
    (key) => {
      const items = libraryItems(section.library, key);
      return [
        [`docs/${section.library}/${key}/llms.txt`, libraryIndex({ ...section, items }, key)],
        [`docs/${section.library}/${key}/llms-full.txt`, full(items)],
      ];
    },
  );
}

function llmsIndex() {
  return (
    [
      `# ${siteName}`,
      '> Documentation of Tinfra and Nestlet, and the Nestlet project write-up. Each page link below is a Markdown copy of that page.',
      ...sections
        .filter(({ items }) => items.length)
        .map(({ name, items }) => `## ${name}\n\n${items.map(link).join('\n')}`),
      [
        '## Optional\n',
        `- [Full text](${siteUrl}/llms-full.txt): every page above in one file`,
        ...docs.flatMap(({ library, name }) => [
          `- [${name}, index](${siteUrl}/docs/${library}/llms.txt): introduction and page list of only the ${name}`,
          `- [${name}, full text](${siteUrl}/docs/${library}/llms-full.txt): only the ${name}`,
        ]),
      ].join('\n'),
    ].join('\n\n') + '\n'
  );
}

function sitemap(paths: PagePath[]) {
  const urls = paths.map((path) => `  <url><loc>${pageUrl(path)}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/** Every generated text file, keyed by its path under `dist/`. */
export function publicationFiles(paths: PagePath[]): Record<string, string> {
  const files: [string, string][] = [
    ['robots.txt', `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`],
    ['sitemap.xml', sitemap(paths)],
    ['llms.txt', llmsIndex()],
    ['llms-full.txt', full(sections.flatMap(({ items }) => items))],
    ...docs.flatMap<[string, string]>((section) => [
      [`docs/${section.library}/llms.txt`, libraryIndex(section)],
      [`docs/${section.library}/llms-full.txt`, full(section.items)],
      ...languageFiles(section),
    ]),
    ...sections
      .flatMap(({ items }) => items)
      .map<[string, string]>((item) => [
        `${canonicalPath(item.path).slice(1)}index.md`,
        item.markdown,
      ]),
  ];
  return Object.fromEntries(files);
}

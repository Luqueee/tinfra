import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import { Link } from '../shared/link';
import remarkGfm from 'remark-gfm';
import { MarkdownPre } from '../shared/code-block';

export type BlogHeading = { depth: number; id: string; text: string; line: number };

function plainText(value: string) {
  return value
    .replace(/[`*_~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function headingSlug(text: string) {
  return (
    plainText(text)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/[\s-]+/g, '-') || 'section'
  );
}

type Fence = { marker: string; length: number };

/** The fence still open after this line, or `null` when the line is not a fence delimiter. */
function nextFence(line: string, fence: Fence | undefined): Fence | undefined | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return fence ?? null;
  const [, run, rest] = match;
  const marker = run[0];
  if (!fence) return marker === '~' || !rest.includes('`') ? { marker, length: run.length } : null;
  const closes = marker === fence.marker && run.length >= fence.length && /^[ \t]*$/.test(rest);
  return closes ? undefined : fence;
}

function atxHeading(line: string, index: number) {
  const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/.exec(line);
  if (!atx) return undefined;
  const text = (atx[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim();
  return { depth: atx[1].length, text, line: index + 1 };
}

function canBeSetext(previousLine: string) {
  const previous = previousLine.trim();
  return !(
    !previous ||
    /^ {0,3}#{1,6}(?:[ \t]|$)/.test(previousLine) ||
    /^(?:#{1,6}[ \t]|>|[-+*][ \t]|\d+[.)][ \t]|`{3,}|~{3,}|<|(?:[-*_]\s*){3,})/.test(previous)
  );
}

function setextHeading(lines: string[], index: number) {
  const setext = /^ {0,3}(=+|-+)[ \t]*$/.exec(lines[index]);
  if (!setext || index === 0 || !canBeSetext(lines[index - 1])) return undefined;
  return { depth: setext[1].startsWith('=') ? 1 : 2, text: lines[index - 1].trim(), line: index };
}

function findHeadings(markdown: string) {
  const lines = markdown.split(/\r?\n/);
  let fence: Fence | undefined;
  return lines.flatMap((line, index) => {
    const next = nextFence(line, fence);
    if (next !== null) {
      fence = next;
      return [];
    }
    if (/^(?: {4,}|\t)/.test(line)) return [];
    return atxHeading(line, index) ?? setextHeading(lines, index) ?? [];
  });
}

export function getBlogHeadings(markdown: string): BlogHeading[] {
  const counts = new Map<string, number>();
  return findHeadings(markdown).map(({ depth, text: rawText, line }) => {
    const text = plainText(rawText);
    const base = headingSlug(text);
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    return { depth, text, line, id: count ? `${base}-${count}` : base };
  });
}

const elements: Components = {
  pre: MarkdownPre,
  img: ({ src, alt, title }) => <img src={src} alt={alt ?? ''} title={title} loading="lazy" />,
  blockquote: ({ children }) => <blockquote>{children}</blockquote>,
  table: ({ children }) => (
    <div className="my-[24px] overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
  a: ({ href, children }) => {
    if (href?.startsWith('/')) return <Link to={href}>{children}</Link>;
    const external = href?.startsWith('https://') || href?.startsWith('http://');
    return (
      <a
        href={href}
        target={external ? '_blank' : undefined}
        rel={external ? 'noreferrer' : undefined}
      >
        {children}
      </a>
    );
  },
};

function headingComponents(headings: BlogHeading[]): Components {
  const ids = new Map(headings.map(({ line, id }) => [line, id]));
  const heading =
    (Tag: 'h2' | 'h3' | 'h4' | 'h5' | 'h6'): Components['h2'] =>
    ({ children, node }) => <Tag id={ids.get(node?.position?.start.line ?? 0)}>{children}</Tag>;
  return {
    h1: heading('h2'),
    h2: heading('h2'),
    h3: heading('h3'),
    h4: heading('h4'),
    h5: heading('h5'),
    h6: heading('h6'),
  };
}

// Typesetting follows shadcn/typeset's theme-aware size, leading, and flow approach.
// Reference: https://ui.shadcn.com/docs/typeset
export function BlogMarkdown({
  content,
  headings,
  className,
  overrides,
  plugins = [],
}: {
  content: string;
  headings: BlogHeading[];
  className: string;
  overrides?: Components;
  plugins?: Options['remarkPlugins'] & object;
}) {
  const components: Components = {
    ...headingComponents(headings),
    ...elements,
    ...overrides,
  };

  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm, ...plugins]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

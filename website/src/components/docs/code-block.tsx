import { Check, Copy } from 'lucide-react';
import hljs from 'highlight.js/lib/common';
import type { ExtraProps } from 'react-markdown';
import { fenceAttribute } from '../../lib/fences';
import { useCopyCode } from '../shared/code-block';

/** Splits highlighted HTML into lines, reopening the spans that cross a line break. */
function splitLines(html: string) {
  const open: string[] = [];
  return html.split('\n').map((line) => {
    const reopened = open.join('');
    for (const [tag] of line.matchAll(/<span[^>]*>|<\/span>/g)) {
      if (tag === '</span>') open.pop();
      else open.push(tag);
    }
    return reopened + line + '</span>'.repeat(open.length);
  });
}

/** Reads `title="file.ts" {1,3-4}` from a fence's info string. */
function parseMeta(meta: string) {
  const title = /\btitle="([^"]*)"/.exec(meta)?.[1];
  const marked = new Set<number>();
  for (const range of /\{([\d,\s-]+)\}/.exec(meta.replace(/\btitle="[^"]*"/, ''))?.[1].split(',') ??
    []) {
    const [from, to = from] = range.split('-').map(Number);
    for (let line = from; line <= to; line++) marked.add(line);
  }
  return { title, marked };
}

function highlightRows(source: string, language?: string, marked?: Set<number>) {
  const known = language && hljs.getLanguage(language) ? language : 'plaintext';
  return splitLines(hljs.highlight(source, { language: known }).value)
    .map(
      (line, index) =>
        `<span class="docs-row${marked?.has(index + 1) ? ' docs-hit' : ''}">${line}</span>`,
    )
    .join('');
}

export function CodeFigure({
  source,
  language,
  label,
  marked,
}: {
  source: string;
  language?: string;
  label: string;
  marked?: Set<number>;
}) {
  const rows = highlightRows(source, language, marked);
  const { copied, copyFailed, copyCode } = useCopyCode(source);

  return (
    <figure className="docs-block">
      <figcaption>
        <span>{label}</span>
        <button
          type="button"
          onClick={copyCode}
          aria-label={copied ? 'Code copied' : `Copy code: ${label}`}
        >
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          {copied ? 'Copied' : copyFailed ? 'Select and copy' : 'Copy'}
        </button>
      </figcaption>
      <pre tabIndex={0}>
        <code dangerouslySetInnerHTML={{ __html: rows }} />
      </pre>
      <span className="sr-only" aria-live="polite">
        {copyFailed ? 'Unable to copy code.' : copied ? 'Code copied to clipboard.' : ''}
      </span>
    </figure>
  );
}

/** The text, language and info string of the `<code>` inside a fence's `<pre>`. */
function preCode(node: ExtraProps['node']) {
  const code = node?.children[0];
  if (code?.type !== 'element') return { source: '', language: undefined, meta: '' };
  const text = code.children[0];
  const source = text?.type === 'text' ? text.value.replace(/\n$/, '') : '';
  const { className } = code.properties;
  const data: { meta?: unknown } = code.data ?? {};
  return {
    source,
    language: /language-([\w-]+)/.exec(String(className))?.[1],
    meta: typeof data.meta === 'string' ? data.meta : '',
  };
}

function defaultLabel(language?: string) {
  if (/^(?:sh|bash|shell|console)$/.test(language ?? '')) return 'Terminal';
  return language ?? 'Code';
}

/** The code, label and marked lines of one `<pre>` produced from a fence. */
export function readPre(node: ExtraProps['node']) {
  const { source, language, meta } = preCode(node);
  const { title, marked } = parseMeta(meta);
  const label = title ?? defaultLabel(language);
  return { source, language, label, marked, tab: fenceAttribute(meta, 'tab') };
}

export function DocsPre({ node }: ExtraProps) {
  const { source, language, label, marked } = readPre(node);
  return <CodeFigure source={source} language={language} label={label} marked={marked} />;
}

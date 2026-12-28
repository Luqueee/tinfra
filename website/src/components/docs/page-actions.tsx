import { useState } from 'react';
import { docsLibraries, docsRoot } from '../../data/docs';
import { canonicalPath } from '../../lib/seo';
import type { DocsPage } from '../../types/docs-page';
import { ExternalLink } from '../shared/external-link';

export function PageActions({ page }: { page: DocsPage }) {
  const [status, setStatus] = useState('Copy as Markdown');
  const markdown = `${canonicalPath(page.path)}index.md`;
  const slug = page.path.slice(docsRoot(page.library).length).replace(/^\//, '') || 'index';

  const { languages = {} } = docsLibraries[page.library];

  async function copy() {
    try {
      const response = await fetch(markdown);
      if (!response.ok) throw new Error(`${response.status}`);
      await navigator.clipboard.writeText(await response.text());
      setStatus('Copied');
    } catch {
      setStatus('Copy failed: open the Markdown view');
    }
  }

  return (
    <p className="docs-page-actions">
      <a href={markdown}>View Markdown</a>
      <button type="button" onClick={copy} aria-live="polite">
        {status}
      </button>
      {!page.content.includes('This page is generated from') && (
        <ExternalLink
          href={`https://github.com/tinfra-dev/tinfra/edit/main/website/content/docs/${page.library}/${slug}.md`}
        >
          Edit this page
        </ExternalLink>
      )}
      <a href={`/${page.library}/llms.txt`}>llms.txt</a>
      {page.languages
        ?.filter((key) => languages[key])
        .map((key) => (
          <a key={key} href={`/${page.library}/${key}/llms.txt`}>
            {languages[key]} llms.txt
          </a>
        ))}
      <ExternalLink href={docsLibraries[page.library].repository}>Source</ExternalLink>
    </p>
  );
}

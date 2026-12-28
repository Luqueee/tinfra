import type { Components } from 'react-markdown';
import { demos } from 'virtual:demos';
import { demoKey, demoMarker } from '../../lib/demos';
import type { DocsPage } from '../../types/docs-page';
import { BlogMarkdown, type BlogHeading } from '../blog/blog-content';
import { DocsPre } from './code-block';
import { DocsDiv, remarkCodeTabs } from './code-tabs';
import { DocsDemo } from './demo';

function demoParagraph(path: string): Components['p'] {
  return ({ children }) => {
    const [, library, id] = (typeof children === 'string' && demoMarker.exec(children)) || [];
    if (!id) return <p>{children}</p>;
    const demo = demos[demoKey(library, id)];
    if (!demo) throw new Error(`${path}: unknown ${library} demo "${id}"`);
    return <DocsDemo demo={demo} />;
  };
}

function anchorHeading(headings: BlogHeading[], Tag: 'h2' | 'h3'): Components['h2'] {
  return ({ children, node }) => {
    const id = headings.find(({ line }) => line === node?.position?.start.line)?.id;
    const linked = node?.children.some(
      (child) => child.type === 'element' && child.tagName === 'a',
    );
    return <Tag id={id}>{linked ? children : <a href={`#${id}`}>{children}</a>}</Tag>;
  };
}

export function DocsProse({ page, headings }: { page: DocsPage; headings: BlogHeading[] }) {
  return (
    <BlogMarkdown
      content={page.content}
      headings={headings}
      className="docs-prose"
      plugins={[remarkCodeTabs]}
      overrides={{
        h2: anchorHeading(headings, 'h2'),
        h3: anchorHeading(headings, 'h3'),
        p: demoParagraph(page.path),
        pre: DocsPre,
        div: DocsDiv,
      }}
    />
  );
}

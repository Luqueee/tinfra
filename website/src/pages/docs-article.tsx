import { useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { getBlogHeadings } from '../components/blog/blog-content';
import { DocsBar } from '../components/docs/docs-bar';
import { DocsCrumb } from '../components/docs/docs-crumb';
import { DocsIntro } from '../components/docs/docs-intro';
import { DocsNav } from '../components/docs/docs-nav';
import { DocsPager } from '../components/docs/docs-pager';
import { DocsProse } from '../components/docs/docs-prose';
import { DocsToc } from '../components/docs/docs-toc';
import { PageActions } from '../components/docs/page-actions';
import type { DocsPage } from '../types/docs-page';

function DocsMain({ page, libraryPages }: { page: DocsPage; libraryPages: DocsPage[] }) {
  const headings = useMemo(() => getBlogHeadings(page.content), [page.content]);
  const index = libraryPages.findIndex((item) => item.path === page.path);
  return (
    <div className="docs-main">
      <DocsCrumb page={page} />
      {index === 0 ? (
        <DocsIntro page={page} />
      ) : (
        <>
          <h1>{page.title}</h1>
          <p className="docs-lead">{page.description}</p>
        </>
      )}
      <PageActions key={page.path} page={page} />
      <article aria-label={page.title}>
        <DocsProse page={page} headings={headings} />
      </article>
      <DocsPager previous={libraryPages[index - 1]} next={libraryPages[index + 1]} />
    </div>
  );
}

export function DocsArticle({ page, pages }: { page: DocsPage; pages: DocsPage[] }) {
  const { pathname } = useLocation();
  // Keyed by path, so following any link closes the menu.
  const [menuPath, setMenuPath] = useState<string>();
  const menuOpen = menuPath === pathname;
  const libraryPages = pages.filter((item) => item.library === page.library);
  const toc = useMemo(
    () => getBlogHeadings(page.content).filter(({ depth }) => depth === 2 || depth === 3),
    [page.content],
  );

  return (
    <main className="notebook docs flex-1">
      <DocsBar
        page={page}
        pages={pages}
        menuOpen={menuOpen}
        onToggle={() => setMenuPath(menuOpen ? undefined : pathname)}
      />

      <div className="docs-shell">
        <DocsNav
          page={page}
          libraryPages={libraryPages}
          open={menuOpen}
          onFollow={() => setMenuPath(undefined)}
        />

        <DocsMain page={page} libraryPages={libraryPages} />

        <DocsToc toc={toc} />
      </div>
    </main>
  );
}

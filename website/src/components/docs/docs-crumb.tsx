import { docsLibraries } from '../../data/docs';
import type { DocsPage } from '../../types/docs-page';
import { Link } from '../shared/link';

export function DocsCrumb({ page }: { page: DocsPage }) {
  return (
    <nav aria-label="Breadcrumb" className="docs-crumb">
      <ol>
        {page.path !== `/docs/${page.library}` && (
          <li>
            <Link to={`/docs/${page.library}`}>{docsLibraries[page.library].name} docs</Link>
          </li>
        )}
        <li>{page.group}</li>
        <li aria-current="page">{page.title}</li>
      </ol>
    </nav>
  );
}

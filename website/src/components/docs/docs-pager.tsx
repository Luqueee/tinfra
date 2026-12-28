import type { DocsPage } from '../../types/docs-page';
import { Link } from '../shared/link';

export function DocsPager({ previous, next }: { previous?: DocsPage; next?: DocsPage }) {
  if (!previous && !next) return null;
  return (
    <nav aria-label="Previous and next pages" className="docs-pager">
      {previous && (
        <Link to={previous.path}>
          <span>Previous</span>
          {previous.title}
        </Link>
      )}
      {next && (
        <Link to={next.path} className="docs-next">
          <span>Next</span>
          {next.title}
        </Link>
      )}
    </nav>
  );
}

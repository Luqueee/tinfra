import type { DocsPage } from '../../types/docs-page';
import { Link } from '../shared/link';

type NavProps = { page: DocsPage; libraryPages: DocsPage[]; open: boolean; onFollow: () => void };

export function DocsNav({ page, libraryPages, open, onFollow }: NavProps) {
  const groups = new Set(libraryPages.map((item) => item.group));
  return (
    <nav
      id="docs-nav"
      aria-label="Documentation"
      className={open ? 'docs-nav open' : 'docs-nav'}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) onFollow();
      }}
    >
      {[...groups].map((group) => (
        <div key={group}>
          <h2>{group}</h2>
          <ul>
            {libraryPages
              .filter((item) => item.group === group)
              .map((item) => (
                <li key={item.path}>
                  <Link to={item.path} aria-current={item === page ? 'page' : undefined}>
                    {item.title}
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

import { Github } from 'lucide-react';
import { docsLibraries, docsRoot, libraryKeys } from '../../data/docs';
import type { DocsPage } from '../../types/docs-page';
import { ExternalLink } from '../shared/external-link';
import { Link } from '../shared/link';
import { DocsSearch } from './search';

function MenuButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="docs-action docs-menu"
      aria-expanded={open}
      aria-controls="docs-nav"
      onClick={(event) => {
        // The open menu fills the screen below the bar, so bring the bar to the top first.
        if (!open)
          event.currentTarget
            .closest('.docs-bar')
            ?.nextElementSibling?.scrollIntoView({ behavior: 'instant' });
        onToggle();
      }}
    >
      Menu
    </button>
  );
}

type BarProps = { page: DocsPage; pages: DocsPage[]; menuOpen: boolean; onToggle: () => void };

export function DocsBar({ page, pages, menuOpen, onToggle }: BarProps) {
  return (
    <div className="docs-bar">
      <div>
        <nav aria-label="Library" className="docs-tabs">
          {libraryKeys.map((library) => (
            <Link
              key={library}
              to={docsRoot(library)}
              aria-current={library === page.library ? 'true' : undefined}
            >
              {docsLibraries[library].name}
            </Link>
          ))}
        </nav>
        <DocsSearch pages={pages} current={page.library} />
        <ExternalLink
          href={docsLibraries[page.library].repository}
          aria-label={`${docsLibraries[page.library].name} on GitHub`}
          className="docs-action"
        >
          <Github size={17} strokeWidth={1.7} aria-hidden="true" />
          <span className="docs-wide">GitHub</span>
        </ExternalLink>
        <MenuButton open={menuOpen} onToggle={onToggle} />
      </div>
    </div>
  );
}

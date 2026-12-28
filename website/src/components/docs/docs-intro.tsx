import { ArrowRight } from 'lucide-react';
import type { DocsPage } from '../../types/docs-page';
import { ProjectNote } from '../projects/project-note';
import { ProjectSketch } from '../projects/project-sketch';
import { Link } from '../shared/link';

/** Heading of a library's first page, with its hand-drawn note and sketch. */
export function DocsIntro({ page }: { page: DocsPage }) {
  return (
    <header className="grid items-center gap-x-8 gap-y-6 min-[800px]:grid-cols-[1fr_30%]">
      <div>
        <h1>{page.title}</h1>
        <div className="mt-2">
          <ProjectNote slug={page.library} />
        </div>
        <p className="docs-lead">{page.description}</p>
        {page.library === 'nestlet' && (
          <Link
            to="/projects/nestlet"
            viewTransition
            className="mt-4 inline-flex items-center gap-[4px] text-[13px] font-bold text-heading hover:text-accent"
          >
            Read story <ArrowRight size={13} aria-hidden="true" className="text-accent" />
          </Link>
        )}
      </div>
      <ProjectSketch slug={page.library} />
    </header>
  );
}

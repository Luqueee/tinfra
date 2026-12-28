import { Github } from 'lucide-react';
import { useLocation } from 'react-router';
import { docsPages, internalPath } from '../../app/seo';
import { ExternalLink } from '../shared/external-link';
import { Link } from '../shared/link';
import { TinfraLogo } from '../shared/tinfra-logo';

const navigationLinkClasses =
  "relative transition-colors duration-180 ease-[ease] hover:text-heading aria-[current=page]:font-bold aria-[current=page]:text-heading after:absolute after:inset-x-0 after:-bottom-[6px] after:h-px after:origin-right after:scale-x-0 after:bg-accent after:transition-transform after:duration-350 after:ease-editorial after:content-[''] hover:after:origin-left hover:after:scale-x-100 focus-visible:after:origin-left focus-visible:after:scale-x-100 motion-reduce:transition-none motion-reduce:after:transition-none";

export function Header() {
  const { pathname } = useLocation();
  const path = internalPath(pathname);
  const inDocs = docsPages.some((page) => page.path === path);
  return (
    <header className="flex min-h-[86px] w-full items-center justify-between gap-[24px] px-[clamp(25px,4vw,72px)] motion-ready:motion-safe:animate-[rise-in_.7s_var(--ease-editorial)_both] max-[641px]:min-h-[72px] max-[641px]:px-[24px]">
      <Link
        to="/"
        viewTransition
        aria-label="Tinfra docs"
        className="motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:active:scale-[.96]"
      >
        <TinfraLogo className="h-[30px]" />
      </Link>
      <nav
        aria-label="Main navigation"
        className="flex items-center gap-[29px] text-[13px] font-medium text-muted max-[641px]:gap-[17px] max-[641px]:text-[12px] max-[401px]:gap-[12px]"
      >
        <Link
          to="/"
          viewTransition
          aria-current={inDocs ? 'page' : undefined}
          className={navigationLinkClasses}
        >
          Docs
        </Link>
        <span aria-hidden="true" className="ml-[2px] h-[17px] w-px bg-line max-[641px]:hidden" />
        <ExternalLink
          href="https://github.com/tinfra-dev"
          aria-label="GitHub"
          className="inline-flex items-center justify-center transition-colors duration-180 ease-[ease] hover:text-heading motion-reduce:transition-none"
        >
          <Github size={18} strokeWidth={1.7} />
        </ExternalLink>
      </nav>
    </header>
  );
}

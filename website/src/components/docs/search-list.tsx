import type { MouseEvent, RefObject } from 'react';
import { CornerDownLeft } from 'lucide-react';
import { docsLibraries } from '../../data/docs';
import type { DocsPage } from '../../types/docs-page';
import { Link } from '../shared/link';
import type { searchPages } from './search-results';

// One dialog per page. Not useId: the prerendered tree yields other ids than the client router, and React keeps the server's.
export const searchId = 'docs-search';

function markMatch(title: string, needle: string) {
  const start = needle ? title.toLowerCase().indexOf(needle) : -1;
  if (start < 0) return title;
  const end = start + needle.length;
  return (
    <>
      {title.slice(0, start)}
      <mark>{title.slice(start, end)}</mark>
      {title.slice(end)}
    </>
  );
}

type OptionProps = {
  page: DocsPage;
  index: number;
  selected: boolean;
  needle: string;
  onHover: (event: MouseEvent, index: number) => void;
  onChoose: (event: MouseEvent) => void;
};

function SearchOption({ page, index, selected, needle, onHover, onChoose }: OptionProps) {
  return (
    <Link
      id={`${searchId}-${index}`}
      to={page.path}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={(event) => onHover(event, index)}
      onClick={onChoose}
    >
      <span className="docs-dialog-text">
        <span className="docs-dialog-title">{markMatch(page.title, needle)}</span>
        <span className="docs-dialog-description">{page.description}</span>
      </span>
      <span className="docs-dialog-group">{page.group}</span>
      <CornerDownLeft size={14} aria-hidden="true" />
    </Link>
  );
}

type ListProps = ReturnType<typeof searchPages> &
  Pick<OptionProps, 'needle' | 'onHover' | 'onChoose'> & {
    selected: number;
    ref: RefObject<HTMLDivElement | null>;
  };

export function SearchList({ ref, groups, results, selected, ...option }: ListProps) {
  return (
    <div ref={ref} id={searchId} role="listbox" aria-label="Pages" className="docs-dialog-list">
      {groups.map((group) => (
        <div key={group.library} role="group" aria-label={docsLibraries[group.library].name}>
          <div className="docs-dialog-library" aria-hidden="true">
            {docsLibraries[group.library].name}
          </div>
          {group.pages.map((page) => {
            const index = results.indexOf(page);
            return (
              <SearchOption
                key={page.path}
                {...option}
                page={page}
                index={index}
                selected={index === selected}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

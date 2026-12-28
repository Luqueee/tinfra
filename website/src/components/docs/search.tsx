import { useSyncExternalStore } from 'react';
import { Search } from 'lucide-react';
import type { DocsLibrary } from '../../data/docs';
import type { DocsPage } from '../../types/docs-page';
import { searchId, SearchList } from './search-list';
import { useSearch } from './use-search';

const never = () => () => {};

type SearchState = ReturnType<typeof useSearch>;

function SearchButton({ onClick }: { onClick: () => void }) {
  // The server cannot know the platform, so it and hydration render the non-Apple label.
  const apple = useSyncExternalStore(
    never,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
  return (
    <button
      type="button"
      className="docs-search-button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Meta+K"
    >
      <span>
        Search<span className="docs-wide"> docs</span>
      </span>
      <kbd className="docs-wide" aria-hidden="true">
        {apple ? '⌘K' : 'Ctrl K'}
      </kbd>
    </button>
  );
}

function SearchInput({ state }: { state: SearchState }) {
  return (
    <div className="docs-dialog-input">
      <Search size={18} strokeWidth={1.7} aria-hidden="true" />
      {/* type="text": a search input clears itself on the first Escape instead of closing. */}
      <input
        type="text"
        inputMode="search"
        enterKeyHint="go"
        value={state.query}
        onChange={(event) => state.search(event.target.value)}
        onKeyDown={state.navigate}
        placeholder="Search Tinfra and Nestlet"
        aria-label="Search pages"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={state.results.length > 0}
        aria-controls={searchId}
        aria-autocomplete="list"
        aria-activedescendant={state.results.length ? `${searchId}-${state.selected}` : undefined}
      />
      <button type="button" onClick={() => state.dialog.current?.close()} aria-label="Close search">
        <kbd>Esc</kbd>
      </button>
    </div>
  );
}

function SearchHints() {
  return (
    <div className="docs-dialog-hints" aria-hidden="true">
      <span>
        <kbd>↑↓</kbd> Navigate
      </span>
      <span>
        <kbd>↵</kbd> Open
      </span>
      <span>
        <kbd>Esc</kbd> Close
      </span>
    </div>
  );
}

export function DocsSearch({ pages, current }: { pages: DocsPage[]; current: DocsLibrary }) {
  const state = useSearch(pages, current);
  const { dialog, groups, results, query } = state;
  return (
    <>
      <SearchButton onClick={state.open} />
      <dialog
        ref={dialog}
        className="docs-dialog"
        aria-label="Search the documentation"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <SearchInput state={state} />
        <div className="docs-dialog-body">
          <SearchList
            ref={state.list}
            groups={groups}
            results={results}
            selected={state.selected}
            needle={state.needle}
            onHover={state.onHover}
            onChoose={(event) => {
              if (!(event.ctrlKey || event.metaKey || event.shiftKey)) dialog.current?.close();
            }}
          />
          <p role="status" className="docs-dialog-empty">
            {results.length ? '' : `No results for “${query.trim()}”`}
          </p>
        </div>
        <SearchHints />
      </dialog>
    </>
  );
}

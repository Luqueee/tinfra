import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { DocsLibrary } from '../../data/docs';
import type { DocsPage } from '../../types/docs-page';
import { searchId } from './search-list';
import { searchPages } from './search-results';

function useShortcut(open: () => void) {
  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      open();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
}

// Rows scrolling under a resting pointer must not take the selection.
function useHover(select: (index: number) => void) {
  const pointer = useRef('');
  return (event: MouseEvent, index: number) => {
    const position = `${event.clientX},${event.clientY}`;
    if (position === pointer.current) return;
    pointer.current = position;
    select(index);
  };
}

function step(key: string, selected: number, count: number) {
  return (selected + (key === 'ArrowDown' ? 1 : -1) + count) % count;
}

export function useSearch(pages: DocsPage[], current: DocsLibrary) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const needle = query.trim().toLowerCase();
  const { groups, results } = searchPages(pages, current, needle);
  const onHover = useHover(setSelected);

  function search(value: string) {
    setQuery(value);
    setSelected(0);
    list.current?.scrollTo(0, 0);
  }

  function open() {
    if (dialog.current?.open) return;
    search('');
    dialog.current?.showModal();
  }

  useShortcut(open);

  function navigate(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      document.getElementById(`${searchId}-${selected}`)?.click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = step(event.key, selected, results.length);
      setSelected(next);
      document.getElementById(`${searchId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    }
  }

  return {
    dialog,
    list,
    query,
    needle,
    selected,
    groups,
    results,
    search,
    open,
    navigate,
    onHover,
  };
}

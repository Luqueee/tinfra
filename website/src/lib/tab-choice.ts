import { useSyncExternalStore } from 'react';
import type { TabKind } from './fences';

const listeners = new Set<() => void>();
// Holds the choice when localStorage is blocked.
const memory: Partial<Record<TabKind, string>> = {};

function read(kind: TabKind) {
  try {
    return memory[kind] ?? localStorage.getItem(`docs-tab-${kind}`) ?? '';
  } catch {
    return memory[kind] ?? '';
  }
}

export function chooseTab(kind: TabKind, name: string) {
  memory[kind] = name;
  try {
    localStorage.setItem(`docs-tab-${kind}`, name);
  } catch {
    // The choice still holds for this visit.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The reader's tab for this kind, shared by every group. `undefined` while prerendering and
 * hydrating, so both render every variant; `''` once mounted with nothing chosen yet.
 */
export function useTabChoice(kind: TabKind) {
  return useSyncExternalStore<string | undefined>(
    subscribe,
    () => read(kind),
    () => undefined,
  );
}

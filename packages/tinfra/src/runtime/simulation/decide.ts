import type { Decision, Expected, OperationId } from './model';

/** Orders names by their code units, never by locale. */
export function compareNames(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function sameOperation(a: OperationId, b: OperationId): boolean {
  return a.actor === b.actor && a.operation === b.operation && a.occurrence === b.occurrence;
}

function sameOperations(a: readonly OperationId[], b: readonly OperationId[]): boolean {
  return (
    a.length === b.length &&
    a.every((id, index) => {
      const other = b[index];
      return other !== undefined && sameOperation(id, other);
    })
  );
}

/**
 * The index in `enabled`, which is in actor order, of the operation to run next, or -1 when the
 * run diverged from `expected`.
 */
export function choose(enabled: readonly OperationId[], expected: Expected | undefined): number {
  if (!expected) return 0;
  if (expected.enabled && !sameOperations(expected.enabled, enabled)) return -1;
  return enabled.findIndex((id) => sameOperation(id, expected.selected));
}

/**
 * The expected decisions of the next run of a depth-first exploration: those of `journal` up to its
 * deepest decision that has an enabled operation after the selected one, which is selected instead.
 * `undefined` when no decision has one.
 */
export function nextPrefix(journal: readonly Decision[]): readonly Expected[] | undefined {
  for (let depth = journal.length - 1; depth >= 0; depth--) {
    const decision = journal[depth];
    if (!decision) continue;
    const { enabled } = decision;
    const selected = enabled[enabled.findIndex((id) => sameOperation(id, decision.selected)) + 1];
    if (!selected) continue;
    const before = journal.slice(0, depth);
    return [
      ...before.map((earlier) => ({ selected: earlier.selected, enabled: earlier.enabled })),
      { selected, enabled },
    ];
  }
  return undefined;
}

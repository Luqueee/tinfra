import type { Expected, OperationId } from './model';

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

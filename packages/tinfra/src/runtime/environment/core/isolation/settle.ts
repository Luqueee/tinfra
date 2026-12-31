import type { Fork } from '../../../resources';

/** How long creating a private copy may take when the resource declares no `startupTimeoutMs`. */
export const forkTimeoutMs = 60_000;

/**
 * Removes a copy, or, when its scope failed and the binding asked for `keep`, leaves it and says
 * where it is.
 */
export async function settle(
  copy: Fork,
  signal: AbortSignal,
  binding: {
    readonly name: string;
    readonly failed: { readonly name?: string } | undefined;
    readonly keep: 'on-failure' | undefined;
  },
): Promise<void> {
  const { name, failed, keep } = binding;
  if (!failed || !keep || !copy.keep) return copy.release({ signal });
  const owner = failed.name === undefined ? 'a failed scope' : `test "${failed.name}"`;
  console.error(`Kept "${name}" of ${owner}: ${copy.keep()}`);
}

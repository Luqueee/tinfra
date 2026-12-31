import { TinfraError } from '../errors';
import type { Environment } from './model';

/** A host executable that a binding declared with `requires` and that was not found. */
export interface MissingBinary {
  /** The binding that needs it. */
  readonly binding: string;
  readonly bin: string;
  readonly hint?: string;
}

/** The declared executables that are missing for the resources of `environment`, by binding. */
export function missingBinaries(environment: Environment): readonly MissingBinary[] {
  return Object.entries(environment).flatMap(([binding, resource]) =>
    (resource.missing?.() ?? []).map(({ bin, hint }) => ({
      binding,
      bin,
      ...(hint === undefined ? {} : { hint }),
    })),
  );
}

/** Rejects, listing all of them, when something is missing. */
export function requireBinaries(missing: readonly MissingBinary[]): void {
  if (missing.length === 0) return;
  const lines = missing.map(
    ({ binding, bin, hint }) => `${binding} needs \`${bin}\` in PATH${hint ? ` → ${hint}` : ''}`,
  );
  throw new TinfraError('missing_binary', `Missing executables:\n${lines.join('\n')}`);
}

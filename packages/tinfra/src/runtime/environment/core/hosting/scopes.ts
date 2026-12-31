import { TinfraError } from '../../../errors';
import type { Bindings, Names, SessionOutputs, SessionScope, SuiteScope } from '../../types';

/** The part of a `Tinfra` that connects it to a runner: the session and suite scopes of a file. */
export interface Attachable<B extends Bindings> {
  openFile(
    names: readonly Names<B>[],
    outputs: SessionOutputs,
  ): Promise<{ session: SessionScope<B, Names<B>>; suite: SuiteScope<B, Names<B>> }>;
}

export async function openScopes<B extends Bindings>(
  t: Attachable<B>,
  outputs: () => SessionOutputs | undefined,
  names: readonly Names<B>[],
) {
  const current = outputs();
  if (!current)
    throw new TinfraError(
      'missing_resource',
      'Run these tests with `tinfra test`: it acquires the project resources',
    );
  return t.openFile(names, current);
}

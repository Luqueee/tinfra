import { TinfraError } from '../../../errors';
import type { Bindings, Names, SessionScope, SuiteScope } from '../../types';

/** The part of a `Tinfra` that connects it to a runner: the session and suite scopes of a file. */
export interface Attachable<B extends Bindings> {
  openFile(
    names: readonly Names<B>[],
    connection?: string,
  ): Promise<{ session: SessionScope<B, Names<B>>; suite: SuiteScope<B, Names<B>> }>;
}

/**
 * The connection of a test process, checked before anything is acquired: a process that `tinfra
 * test` started must have one, and without that mark each file acquires what it needs itself.
 */
export function managedConnection(connection: string | undefined): string | undefined {
  if (connection === undefined && process.env['TINFRA_OUTPUT_PROJECT'] !== undefined)
    throw new TinfraError(
      'missing_resource',
      '`tinfra test` started this process but its test runner got no connection to the run host',
    );
  return connection;
}

export async function openScopes<B extends Bindings>(
  t: Attachable<B>,
  connection: () => string | undefined,
  names: readonly Names<B>[],
) {
  return t.openFile(names, managedConnection(connection()));
}

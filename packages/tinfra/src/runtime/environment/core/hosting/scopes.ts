import { TinfraError } from '../../../errors';
import type { CloseOptions } from '../../types';

/** One test's scope. */
export interface TestScope {
  /** The bindings of `needs`, by name. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Acquires what of `names` the scope does not have yet and returns their values in order. */
  get(names: readonly string[]): Promise<unknown[]>;
  close(options: CloseOptions): Promise<void>;
}

/** What a test file shares between its tests: the session and suite scopes. */
export interface TestFile {
  /** Runs `work` while what the session shares stays up. */
  guard<A>(work: () => Promise<A>): Promise<A>;
  /** `ends` aborts when the runner ends the test early. */
  test(needs: readonly string[], ends?: AbortSignal): Promise<TestScope>;
  close(): Promise<void>;
}

/** The part of a `Tinfra` that connects it to a runner. */
export interface Attachable {
  openFile(connection?: string): Promise<TestFile>;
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

/** A test whose callback does not say what it asks for, and that does not say it either. */
export function needsRequired(test: string) {
  return new TinfraError(
    'needs_required',
    `Test "${test}": its first parameter does not say which bindings it asks for. Destructure them, as in ({ api }) => ..., or pass { needs: ['api'] } as options`,
  );
}

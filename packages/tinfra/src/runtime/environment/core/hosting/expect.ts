import { combineFailures, TinfraError } from '../../../errors';
import type { Environment } from '../../../resources';
import type { Deadline, SessionOutputs } from '../../types';

/** A probe that never settles would block teardown; past this it counts as not verified. */
const defaultExpectTimeoutMs = 30_000;

async function settled<T>(work: () => T | Promise<T>, expectTimeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The check did not settle within ${expectTimeoutMs} ms`)),
      expectTimeoutMs,
    );
  });
  try {
    return await Promise.race([Promise.resolve().then(work), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function verify(name: string, resource: Environment[string], outputs: SessionOutputs) {
  const expect = resource.expect;
  if (!expect) return undefined;
  const why = expect.reason === undefined ? '' : `: ${expect.reason}`;
  try {
    const deadline = expect.timeoutMs ?? defaultExpectTimeoutMs;
    if (await settled(() => expect.used(outputs[name] ?? {}), deadline)) return undefined;
  } catch (cause) {
    return new TinfraError(
      'expectation_failed',
      `Could not check that binding "${name}" was used${why}`,
      { cause },
    );
  }
  return new TinfraError(
    'expectation_failed',
    `Binding "${name}" was expected to be used during the session, but it was not${why}`,
  );
}

/**
 * Runs the `expect.used` checks of the started resources, in declaration order, and fails with
 * every binding that was not used; `listed` does it with a list also for one. Nothing is printed
 * except the binding name and its own reason.
 */
async function verifyUsed(environment: Environment, outputs: SessionOutputs, listed: boolean) {
  const failures: TinfraError[] = [];
  for (const [name, resource] of Object.entries(environment)) {
    const failure = await verify(name, resource, outputs);
    if (failure) failures.push(failure);
  }
  const [only] = failures;
  if (failures.length > 1 || (listed && only))
    throw new AggregateError(
      failures,
      `Bindings expected to be used were not: ${failures.length} failed`,
    );
  if (only) throw only;
}

/**
 * Checks `expect` after the tests and before `close` (skipped when `failed`: the run already
 * failed), so the probe can still reach the resources. Everything is released even when a check
 * fails; then what failed is thrown, the checks and the release together in one `AggregateError`.
 * The checks have their own timeouts and do not count against the cleanup deadline.
 */
export async function closeChecked(
  environment: Environment,
  outputs: SessionOutputs,
  {
    failed,
    deadline,
    listed = false,
  }: { readonly failed: boolean; readonly deadline: Deadline; readonly listed?: boolean },
  close: () => Promise<void>,
) {
  const unused = failed
    ? undefined
    : await deadline
        .outside(() => verifyUsed(environment, outputs, listed))
        .then(
          () => undefined,
          (error: unknown) => ({ error }),
        );
  const released = await close().then(
    () => undefined,
    (error: unknown) => ({ error }),
  );
  if (unused && released)
    throw combineFailures([released.error, unused.error], 'Expectations failed and cleanup failed');
  if (released) throw released.error;
  if (unused) throw unused.error;
}

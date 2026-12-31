import { Effect, Exit } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import type { ArmedFault, Fault, FaultArming, FaultReport } from '../fault';
import { broken } from './calls';
import type { Ledger, Scene } from './campaign';

function within(work: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const message = `the release of a fault was not confirmed within the ${ms}ms left for cleanup`;
    const timer = setTimeout(() => reject(new TinfraError('timeout', message)), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Releases what was armed, waiting no longer than what the check has left for cleanup. */
const release = (ledger: Ledger, arming: Promise<Pick<ArmedFault, 'release'>>) =>
  Effect.promise(async () => {
    const began = performance.now();
    // One chain, so that an arm that answers late is still released, exactly once. An arm that
    // failed left nothing to release.
    const closing = arming.then(
      (armed) => armed.release(),
      () => {},
    );
    await within(closing, ledger.cleanupLeftMs).catch((error: unknown) => {
      ledger.cleanup.push(error);
    });
    const took = Math.ceil(performance.now() - began);
    ledger.cleanupLeftMs = Math.max(0, ledger.cleanupLeftMs - took);
  });

export interface Holder {
  readonly ledger: Ledger;
  readonly scene: Scene;
  /** Aborts the signal of the scenario. */
  readonly stop: () => void;
}

/**
 * Arms a fault so that neither a late answer nor a failed release is lost. Waiting for the arm can
 * be interrupted: it then learns it from its signal, and is released when it answers.
 */
const arm = <Seen>(fault: Fault<Seen>, arming: FaultArming, { ledger, scene, stop }: Holder) =>
  Effect.gen(function* () {
    yield* scene.inTime;
    const pending = yield* Effect.acquireRelease(
      Effect.sync(() => new Promise<ArmedFault<Seen>>((resolve) => resolve(fault.arm(arming)))),
      // In one finalizer, so that no interruption can come between: the signal first, and then the
      // release, which may be waiting for an arm that only the signal ends.
      (made, exit) =>
        Effect.andThen(
          Exit.isSuccess(exit) ? Effect.void : Effect.sync(stop),
          release(ledger, made),
        ),
    );
    return yield* Effect.tryPromise({
      try: () => pending,
      catch: (error) => (TinfraError.is(error) ? error : broken('arming the fault', error)),
    });
  });

/** Calls while the fault is armed, and what it did, read once it is released. */
export const underFault = <Seen, A, E, R>(
  fault: Fault<Seen> | undefined,
  arming: FaultArming,
  holder: Holder,
  calls: (armed: ArmedFault | undefined) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    if (!fault) {
      const report: FaultReport<Seen> = { injections: [] };
      return { made: yield* calls(undefined), report };
    }
    const { made, armed } = yield* Effect.scoped(
      Effect.gen(function* () {
        const held = yield* arm(fault, arming, holder);
        return { made: yield* calls(held), armed: held };
      }),
    );
    return { made, report: yield* Effect.sync(() => armed.report()) };
  });

import { Clock, Effect, Exit, Option } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import type { ArmedFault, Fault, FaultArming, FaultReport } from '../fault';
import { broken } from './calls';
import type { Ledger, Scene } from './campaign';

const notConfirmed = (ms: number) =>
  new TinfraError(
    'timeout',
    `the release of a fault was not confirmed within the ${Math.floor(ms)}ms left for cleanup`,
  );

/** Releases what was armed, waiting no longer than what the check has left for cleanup. */
const release = (ledger: Ledger, arming: Promise<Pick<ArmedFault, 'release'>>) =>
  Effect.gen(function* () {
    const left = ledger.cleanupLeftMs;
    const began = yield* Clock.monotonicTimeNanos;
    // One chain, so that an arm that answers late is still released, exactly once. An arm that
    // failed left nothing to release.
    const closing = arming.then(
      (armed) => armed.release(),
      () => {},
    );
    const settled = closing.then(
      () => undefined,
      (error: unknown) => ({ error }),
    );
    const answered = yield* Effect.timeoutOption(
      Effect.promise(() => settled),
      left,
    );
    // The clock decides: a release that blocked the event loop answers before the timer fires.
    const took = Number((yield* Clock.monotonicTimeNanos) - began) / 1e6;
    const late = Option.isNone(answered) || took >= left;
    ledger.cleanupLeftMs = late ? 0 : left - took;
    const failed = Option.getOrUndefined(answered);
    if (failed) ledger.cleanup.push(failed.error);
    else if (late) ledger.cleanup.push(notConfirmed(left));
  });

export interface Holder {
  readonly ledger: Ledger;
  readonly scene: Scene;
  /** Aborts the signal of the scenario. */
  readonly stop: () => void;
  /**
   * Records what the calls already prove, when the scenario is cut short before they are judged:
   * during a call, or while the fault is released.
   */
  readonly cut: (report: FaultReport) => void;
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
  Effect.suspend(() => {
    let held: ArmedFault<Seen> | undefined;
    const report = (): FaultReport<Seen> => held?.report() ?? { injections: [] };
    const work = fault
      ? Effect.scoped(
          Effect.gen(function* () {
            held = yield* arm(fault, arming, holder);
            return yield* calls(held);
          }),
        )
      : calls(undefined);
    return work.pipe(
      Effect.flatMap((made) => Effect.sync(() => ({ made, report: report() }))),
      Effect.onInterrupt(() => Effect.sync(() => holder.cut(report()))),
    );
  });

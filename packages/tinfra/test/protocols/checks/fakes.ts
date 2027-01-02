import { CheckError } from '../../../src/protocols/checks';
import type { Prepare } from '../../../src/protocols/checks/engine/model';
import type {
  Fault,
  FaultArming,
  FaultReport,
  Injection,
  TransportCode,
  TransportError,
} from '../../../src/protocols/checks';

export type Effect = Injection['effect'];

/** What the fake does to a submission: the effect, and whether it can tell which one it was. */
export interface Act {
  readonly effect: Effect;
  readonly unproven?: boolean;
}

export interface Plan {
  readonly on?: (submission: number) => Act | undefined;
  readonly uncovered?: string;
  readonly found?: readonly Fault<string>[];
  readonly release?: () => Promise<void>;
  /** Runs before the fault is armed: what makes it slow or fail. */
  readonly arming?: (arming: FaultArming) => Promise<void>;
}

export interface Fake {
  readonly fault: Fault<string>;
  /** Submissions that an injection acted on, and how often the fault was released. */
  readonly injected: number[];
  released: number;
}

export function fake(plan: Plan = {}, label = 'lose the reply of billing'): Fake {
  const state: Fake = {
    injected: [],
    released: 0,
    fault: {
      arm: async (arming) => {
        await plan.arming?.(arming);
        const { admit } = arming;
        const injections: Injection<string>[] = [];
        return {
          submit: async (submission, run) => {
            const act = plan.on?.(submission);
            if (act && admit()) {
              state.injected.push(submission);
              const seen = `seen ${submission}`;
              const to = act.unproven ? 'unproven' : submission;
              injections.push(
                act.effect === 'cut'
                  ? { label, seen, effect: 'cut', submission }
                  : { label, seen, effect: act.effect, submission: to },
              );
            }
            return run();
          },
          report: (): FaultReport<string> => ({
            injections,
            ...(plan.uncovered !== undefined && { uncovered: plan.uncovered }),
            ...(plan.found && { found: plan.found }),
          }),
          release: async () => {
            state.released += 1;
            await plan.release?.();
          },
        };
      },
    },
  };
  return state;
}

export const answer = (status: number) => new Response(null, { status });

/** An error as an adapter throws it for a call that got no response. */
export function noResponse(
  code: TransportCode,
  phase: NonNullable<TransportError['phase']> = 'before_response',
) {
  const label = `no response (${code})`;
  return Object.assign(new Error(label), {
    cause: new Error('socket'),
    code,
    phase,
    '~outcome': { kind: 'transport' as const, code, label },
  });
}

export async function failure(check: Promise<unknown>): Promise<CheckError> {
  const error = await check.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (CheckError.is(error)) return error;
  throw new Error(`expected a CheckError, got ${String(error)}`);
}

/** The parts that a scenario always needs, for a test that is about something else. */
export const plain = {
  cases: { example: 1 },
  given: ({ input }: Prepare<number>) => input,
  read: () => 'state',
  verify: () => true,
};

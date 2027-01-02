import { Effect } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import { underFault } from '../engine/arm';
import { cover, prepare, send, settle, verified } from '../engine/calls';
import type { Call } from '../engine/calls';
import type { Ledger, Scene } from '../engine/campaign';
import type { WithData } from '../engine/model';
import type { FaultReport } from '../fault';
import { judgeAnswers } from './answers';
import type { Results } from './answers';
import type { Operation, ReadyScript } from './model';

/** One scenario of one case. */
export interface Play<Input, Data, State> {
  readonly script: ReadyScript<Input, Data, State>;
  readonly ledger: Ledger;
  readonly scene: Scene;
  readonly input: Input;
  readonly names: readonly string[];
  readonly operations: readonly Operation<Data>[];
}

/** Sends the operation at that place of `run`. */
export type Send = (at: number) => Effect.Effect<Call<unknown>>;

/** Prepares a fresh case, sends what `schedule` says under the faults, and judges the answers. */
export const attempt = <Input, Data, State, E>(
  { script, ledger, scene, input, names, operations }: Play<Input, Data, State>,
  where: string,
  schedule: (send: Send) => Effect.Effect<unknown, E>,
) =>
  Effect.gen(function* () {
    const { context, stop } = yield* prepare(script, input, scene);
    const calls: Call<unknown>[] = [];
    const { id, signal } = context;
    const arming = { id, signal, admit: scene.admit };
    const cut = ({ injections }: FaultReport) => {
      judgeAnswers(scene, { names, calls, where, injections });
    };
    const holder = { ledger, scene, stop, cut };
    const { report } = yield* underFault(script.faults, arming, holder, (armed) =>
      schedule((at) => send(scene, () => operations[at]?.(context), { armed, calls }, at)),
    );
    if (script.faults) cover(scene, report);
    const { injections } = report;
    const judged = judgeAnswers(scene, { names, calls, where, injections });
    const durations = calls.map(({ durationMs }) => durationMs);
    return { ...judged, context, injections, durations };
  });

/** Whether what the author says must always hold does hold. */
export const invariant = <Input, Data, State>(
  { script, scene }: Play<Input, Data, State>,
  results: Results,
  state: State,
  where?: string,
) => {
  const named = Object.fromEntries(results.map(({ name, value }) => [name, value]));
  return script.verify
    ? verified(scene, () => script.verify?.({ results: named, state }), where)
    : Effect.succeed(true);
};

/** What `read` returned or threw, given the results by name. */
export const look = <Input, Data, State>(
  { script, scene }: Play<Input, Data, State>,
  context: WithData<Data>,
  results: Results,
) =>
  Effect.gen(function* () {
    const named = Object.fromEntries(results.map(({ name, value }) => [name, value]));
    const seen = yield* settle(scene, () => script.read({ ...context, results: named }));
    // Two of them are always equal for `isDeepStrictEqual`, so every pair would pass.
    if (!seen.threw && seen.value instanceof Response) {
      const message = `${scene.name}: \`read\` returned a \`Response\`, which cannot be compared: return its body.`;
      return yield* Effect.fail(new TinfraError('scenario_failed', message));
    }
    return seen;
  });

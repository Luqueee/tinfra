import { randomInt } from 'node:crypto';
import { Clock, Effect, Option } from 'effect';
import { TinfraError } from '../../runtime/errors';
import { runAttempt } from './attempt';
import type { Outcome, Stage, Variant } from './attempt';
import { smallChanges } from './changes';
import type { Change } from './changes';
import type { Script, SurvivalTry } from './model';
import { createReport, describeChange, Fragile } from './report';
import { FAULTS, isRead, operationKey } from './wire';
import type { Call, Plan, Wire } from './wire';

const PATIENCE_MS = 5000;
/** Before knowing how long the application pauses between two calls. */
const FIRST_QUIET_MS = 2000;
const QUIET_MS = 400;
/** Nothing is broken in a small change, so there is nothing to recover from. */
const CHANGE_QUIET_MS = 100;
const CHANGES = 100;

interface Unbroken {
  readonly variant: Variant;
  readonly calls: readonly Call[];
}

function variantsOf({ example, variants = {} }: Script): Variant[] {
  const all = Object.entries(variants).map(([name, data]) => ({ name, data }));
  if (example !== undefined) all.unshift({ name: 'example', data: example });
  return all.length > 0 ? all : [{ name: 'scenario', data: undefined }];
}

const notCarried = (refused: ReadonlySet<string>) =>
  refused.size > 0 ? `. Refused, not carried: ${[...refused].join(', ')}` : '';

/** Without this, a mistake in the scenario would be reported as a fragile application. */
const runUnbroken = (stage: Stage, variant: Variant) =>
  Effect.gen(function* () {
    const { clients, calls, problem } = yield* runAttempt(stage, variant, {});
    const failed = clients.find(({ ok }) => !ok);
    if (!failed && !problem) return { variant, calls };
    const why = failed ? `the client saw ${failed.said}` : problem?.wrong;
    const cause = (failed ?? problem)?.cause;
    return yield* Effect.fail(
      new TinfraError(
        'scenario_failed',
        `${variant.name} fails on its own, before breaking anything: ${why}` +
          notCarried(stage.wire.refused),
        cause === undefined ? undefined : { cause },
      ),
    );
  });

const unused = (names: readonly string[], refused: ReadonlySet<string>) =>
  new TinfraError(
    'scenario_failed',
    `The application made no call through this network, so there was nothing to break. ` +
      `Give it these addresses instead of the real ones: ${names.map((name) => `url.${name}`).join(', ')}` +
      notCarried(refused),
  );

const tried = (
  { problem, clients }: Outcome,
  tryOf: Pick<SurvivalTry, 'variant' | 'change' | 'fault' | 'call'>,
): SurvivalTry => ({
  ...tryOf,
  clients: clients.map(({ said }) => said),
  ...(problem ? { result: 'broken', wrong: problem.wrong } : { result: 'passed' }),
});

/** A crash breaks an attempt even when `check` holds. What `check` said, if anything, is kept. */
const unlessCrashed = (one: SurvivalTry, { clients }: Outcome, should: string): SurvivalTry =>
  clients.some(({ crashed }) => crashed)
    ? { ...one, result: 'broken', wrong: one.wrong ?? `The application should ${should}` }
    : one;

/** Nothing is broken here, so a crash comes from the application itself. */
const tryTwice = (stage: Stage, variant: Variant) =>
  Effect.gen(function* () {
    const outcome = yield* runAttempt(stage, variant, { twice: true });
    const one = tried(outcome, { variant: variant.name, fault: 'twice at once' });
    if (stage.script.allowCrashes) return one;
    const should =
      'accept or refuse each client, not crash. If you expect this, set `allowCrashes: true`';
    return unlessCrashed(one, outcome, should);
  });

const breakCall = (stage: Stage, variant: Variant, { fault, ...call }: Plan) =>
  Effect.gen(function* () {
    const plan = { ...call, fault };
    let outcome = yield* runAttempt(stage, variant, { plan });
    // Two calls that race may have changed places: give it another chance.
    if (!outcome.broke) outcome = yield* runAttempt(stage, variant, { plan });
    const tryOf = { variant: variant.name, fault, call };
    if (outcome.broke) return tried(outcome, tryOf);
    return { ...tryOf, result: 'missed', clients: [] } satisfies SurvivalTry;
  });

const turnKey = (call: Call) => `${operationKey(call)} ${call.turn}`;

/** Every call of the variant, broken in every way, unless another variant already tried it. */
const breakCalls = (stage: Stage, { variant, calls }: Unbroken, triedBy: Map<string, string>) =>
  Effect.gen(function* () {
    const tries: SurvivalTry[] = [];
    for (const call of calls) {
      const key = turnKey(call);
      const like = triedBy.get(key);
      triedBy.set(key, like ?? variant.name);
      for (const fault of FAULTS) {
        if (fault === 'reply lost' && isRead(call)) continue;
        const tryOf = { variant: variant.name, fault, call };
        tries.push(
          like === undefined
            ? yield* breakCall(stage, variant, { ...call, fault })
            : { ...tryOf, result: 'skipped', like, clients: [] },
        );
      }
    }
    return tries;
  });

const tryChange = (stage: Stage, { data, ...change }: Change) =>
  Effect.gen(function* () {
    const variant: Variant = { name: describeChange(change), data };
    const tryOf = { variant: variant.name, change };
    const attempt = yield* Effect.option(runAttempt(stage, variant, {}));
    const refused: SurvivalTry = { ...tryOf, result: 'refused', clients: [] };
    // `given` did not accept it.
    if (Option.isNone(attempt)) return { variant, calls: [], one: refused };
    const { calls, clients } = attempt.value;
    const one = tried(attempt.value, tryOf);
    if (clients.every(({ ok }) => ok)) return { variant, calls, one };
    const refusal = { ...refused, clients: one.clients };
    const should = 'accept or refuse this data, not crash';
    return { variant, calls, one: unlessCrashed(refusal, attempt.value, should) };
  });

/** Small changes to the example, and the calls that only they make, broken in every way. */
const tryChanges = (stage: Stage, seed: number, quiet: number, triedBy: Map<string, string>) =>
  Effect.gen(function* () {
    const { example, changes = CHANGES } = stage.script;
    const quietAfterFaults = stage.quiet;
    const tries: SurvivalTry[] = [];
    const brokenFields = new Set<string>();
    let left = changes;
    for (const change of smallChanges(example, seed, brokenFields)) {
      if (left <= 0) break;
      left -= 1;
      stage.quiet = quiet;
      const { variant, calls, one } = yield* tryChange(stage, change);
      tries.push(one);
      if (one.result === 'broken') brokenFields.add(change.field);
      if (one.result !== 'passed') continue;
      stage.quiet = quietAfterFaults;
      const fresh = calls.filter((call) => call.turn === 0 && !triedBy.has(turnKey(call)));
      const found = yield* breakCalls(stage, { variant, calls: fresh }, triedBy);
      tries.push(
        ...found.map((other) => ({ ...other, ...(one.change && { change: one.change }) })),
      );
    }
    return tries;
  });

/** Whether so many attempts used up something, such as stock. */
const refusesExample = (stage: Stage) =>
  Effect.gen(function* () {
    const example = { name: 'example', data: stage.script.example };
    const attempt = yield* Effect.option(runAttempt(stage, example, {}));
    return Option.isNone(attempt) || attempt.value.clients.some(({ ok }) => !ok);
  });

/**
 * Runs every variant unbroken, then with two clients at once, then breaking one call at a time. The
 * small changes go last: so many attempts may use up something that the others need.
 */
export const survive = (wire: Wire, script: Script, services: readonly string[]) =>
  Effect.gen(function* () {
    const began = yield* Clock.monotonicTimeNanos;
    const patience = script.patience ?? PATIENCE_MS;
    const stage: Stage = {
      wire,
      script,
      patience,
      quiet: Math.min(FIRST_QUIET_MS, patience),
      longestPause: 0,
    };

    const unbroken: Unbroken[] = [];
    for (const variant of variantsOf(script)) unbroken.push(yield* runUnbroken(stage, variant));
    if (services.length > 0 && unbroken.every(({ calls }) => calls.length === 0)) {
      return yield* Effect.fail(unused(services, wire.refused));
    }
    // Learned now, because the pauses are longer when something is broken.
    const { longestPause } = stage;
    const quietFrom = (least: number) => Math.min(Math.max(least, longestPause * 3), patience);
    stage.quiet = quietFrom(QUIET_MS);

    const tries: SurvivalTry[] = [];
    const triedBy = new Map<string, string>();
    for (const one of unbroken) {
      tries.push(yield* tryTwice(stage, one.variant));
      tries.push(...(yield* breakCalls(stage, one, triedBy)));
    }
    const seed = script.seed ?? randomInt(1_000_000);
    const changed = yield* tryChanges(stage, seed, quietFrom(CHANGE_QUIET_MS), triedBy);
    const usedUp =
      changed.some(({ result }) => result === 'refused') && (yield* refusesExample(stage));
    const elapsed = (yield* Clock.monotonicTimeNanos) - began;
    const report = createReport([...tries, ...changed], {
      durationMs: Math.round(Number(elapsed) / 1e6),
      ...(changed.length > 0 && { seed }),
      usedUp,
      refused: wire.refused,
    });
    return report.broken.length > 0 ? yield* Effect.fail(new Fragile(report)) : report;
  });

import { Cause, Effect, Exit } from 'effect';
import { blameCaller } from '../../runtime/resources';
import { matches, observedOf } from '../checks';
import { learn } from './learn';
import type { Learned } from './learn';
import { brokenMessage, crashedMessage } from './message';
import type { AtOnceScenario, Broken, Operations, Reply, Round, Script } from './model';
import { broken, call, crashed, observe, start, unjudged } from './perform';

const TRIES = 100;

/** Sends each refused operation once more: the loser of a conflict may have to try again. */
const retry = (operations: Operations, replies: readonly Reply[], round: Round) =>
  Effect.forEach(
    operations.filter(([name]) => replies.some((reply) => reply.name === name && !reply.ok)),
    (operation) => call(operation, round),
  );

/** What an attempt left. A `read` that throws is not what either order leaves. */
const look = (script: Script, serial: Learned['serial'], round: Round, replies: readonly Reply[]) =>
  Effect.map(observe(script, round), (seen) => {
    if (seen.error) {
      const got: Broken['got'] = { threw: seen.error.said };
      return { got, cause: seen.error.cause, explained: false };
    }
    const got: Broken['got'] = observedOf(replies, seen.value);
    return { got, cause: undefined, explained: matches(serial, got) };
  });

/**
 * Sends both at once. Fails if neither order explains what happened, and otherwise returns the
 * replies that crashed.
 */
const attempt = (script: Script, operations: Operations, learned: Learned, number: number) =>
  Effect.gen(function* () {
    const { serial, jitter } = learned;
    const round = yield* start(script, `in attempt ${number}`);
    const replies = yield* Effect.forEach(
      operations,
      (operation) =>
        Effect.sleep(Math.random() * jitter).pipe(Effect.andThen(call(operation, round))),
      { concurrency: 'unbounded' },
    );
    let again: readonly Reply[] = [];
    let left = yield* look(script, serial, round, replies);
    if (!left.explained && replies.some(({ ok }) => !ok)) {
      again = yield* retry(operations, replies, round);
      left = yield* look(script, serial, round, [...replies, ...again]);
    }
    if (left.explained) return [...replies, ...again].filter((reply) => reply.crashed);
    const { got, cause } = left;
    const tries = script.tries ?? TRIES;
    const found = { attempt: number, tries, id: round.id, replies, again, got };
    return yield* Effect.fail(broken(brokenMessage(serial, found), cause));
  });

/** Why there is nothing that can be tried. */
function unusable(operations: Operations, tries: number) {
  if (operations.length !== 2) {
    return unjudged(`\`run\` needs exactly two operations, and has ${operations.length}.`);
  }
  if (Number.isInteger(tries) && tries > 0) return undefined;
  return unjudged(`\`tries\` must be a positive integer, not ${tries}.`);
}

const judge = (script: Script) =>
  Effect.gen(function* () {
    const operations = Object.entries(script.run);
    const tries = script.tries ?? TRIES;
    const wrong = unusable(operations, tries);
    if (wrong) yield* Effect.fail(wrong);
    const learned = yield* learn(script, operations);
    const crashes: (readonly Reply[])[] = [];
    for (let number = 1; number <= tries; number++) {
      crashes.push(yield* attempt(script, operations, learned, number));
    }
    const [first] = crashes.flat();
    if (!first || script.allowCrashes) return;
    const names = operations.map(([name]) => name);
    yield* Effect.fail(crashed(crashedMessage(names, crashes), first.cause));
  });

/**
 * Runs two different operations at the same time, and fails when the result is not what one after
 * the other would leave, whichever goes first. It also fails when an operation crashes, unless the
 * scenario has `allowCrashes`.
 *
 * @remarks Preview: its API may change in a minor version.
 * @example
 * await atOnce({
 *   given: (id) => createTeam(id, ['ana', 'leo']),
 *   run: {
 *     'ana leaves': (id, team) => leave(team, 'ana'),
 *     'leo leaves': (id, team) => leave(team, 'leo'),
 *   },
 *   read: (id, team) => membersOf(team),
 * });
 */
export async function atOnce<Given = undefined>(scenario: AtOnceScenario<Given>): Promise<void> {
  const blame = blameCaller(atOnce);
  const { signal } = scenario;
  signal?.throwIfAborted();
  // Only the typed failures are Tinfra's own; a defect keeps the trace it was thrown with.
  const program = Effect.mapError(judge(scenario), blame);
  const exit = await Effect.runPromiseExit(program, signal ? { signal } : undefined);
  if (Exit.isSuccess(exit)) return;
  if (signal?.aborted) throw signal.reason;
  throw Cause.squash(exit.cause);
}

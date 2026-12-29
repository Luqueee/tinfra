import { randomBytes } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import { Effect } from 'effect';
import { TinfraError } from '../../runtime/resources';
import type { Script } from './model';
import { repeated } from './wire';
import type { Call, How, Wire } from './wire';

export interface Variant {
  readonly name: string;
  readonly data: unknown;
}

/** What every attempt of a scenario shares. */
export interface Stage {
  readonly wire: Wire;
  readonly script: Script;
  readonly patience: number;
  /** How long without calls means that the application has finished. */
  quiet: number;
  /** The longest pause between two calls, seen while nothing was broken. */
  longestPause: number;
}

interface Client {
  readonly ok: boolean;
  /** The application neither accepted nor refused: a status of 500 or more, or a closed connection. */
  readonly crashed?: boolean;
  readonly said: string;
  readonly cause?: unknown;
}

export interface Outcome {
  readonly clients: readonly Client[];
  readonly calls: readonly Call[];
  /** Whether the call to break happened. */
  readonly broke: boolean;
  /** What `check` said, unless it held or the client of an unbroken attempt failed. */
  readonly problem?: { readonly wrong: string; readonly cause?: unknown };
}

const STEP_MS = 25;

/** The start of a message, without colours. */
export function brief(error: unknown, lines = 1): string {
  const text = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  const kept = text.split('\n').filter((line) => line.trim() !== '');
  return kept.slice(0, lines).join('\n') || 'failed without a message';
}

/** Waits until the application makes no more calls: it may go on working after it answers. */
const settle = (stage: Stage) =>
  Effect.gen(function* () {
    const { wire, quiet, patience } = stage;
    const start = performance.now();
    let last = start;
    // An application that never stops calling is not worth waiting for.
    while (performance.now() < start + quiet + patience) {
      if (wire.lastActivity > last) {
        stage.longestPause = Math.max(stage.longestPause, wire.lastActivity - last);
        last = wire.lastActivity;
      }
      if (wire.inFlight === 0 && performance.now() - last >= quiet) return;
      yield* Effect.sleep(STEP_MS);
    }
  });

const waitUntil = (done: () => boolean, patience: number) =>
  Effect.gen(function* () {
    const end = performance.now() + patience;
    while (!done() && performance.now() < end) yield* Effect.sleep(STEP_MS);
  });

/** A typed client answers with an object that has the `Response`, and does not throw when it is not `ok`. */
const answerOf = (seen: unknown) =>
  typeof seen === 'object' && seen !== null && 'response' in seen ? seen.response : seen;

/** Frees the connection without cutting an application that is still answering. */
const drain = async (response: Response) => {
  if (response.bodyUsed) return;
  await response.arrayBuffer().catch((error: unknown) => {
    // A crash stays a crash when its body does not arrive.
    if (response.status < 500) throw error;
  });
};

const answered = ({ ok, status }: Response) => ({
  ok,
  crashed: status >= 500,
  said: String(status),
});

const actAsClient = (run: () => unknown) =>
  Effect.promise(async (): Promise<Client> => {
    try {
      const seen = answerOf(await run());
      if (!(seen instanceof Response)) return { ok: true, said: 'ok' };
      await drain(seen);
      return answered(seen);
    } catch (error) {
      // A typed client throws an error that has the `Response`, such as `HttpStatusError`.
      const seen = answerOf(error);
      if (seen instanceof Response && !seen.ok) return { ...answered(seen), cause: error };
      // What `fetch` throws when there is no answer. It is also how a bug looks.
      return { ok: false, crashed: error instanceof TypeError, said: brief(error), cause: error };
    }
  });

const checkOnce = (check: () => unknown) =>
  Effect.promise(async (): Promise<Outcome['problem']> => {
    try {
      return (await check()) === false ? { wrong: 'check returned false' } : undefined;
    } catch (error) {
      return { wrong: brief(error, 8), cause: error };
    }
  });

/** The application may still be recovering, so a failed check is repeated for a while. */
const checkPatiently = (check: () => unknown, patience: number) =>
  Effect.gen(function* () {
    const end = performance.now() + patience;
    for (;;) {
      const problem = yield* checkOnce(check);
      if (!problem || performance.now() >= end) return problem;
      yield* Effect.sleep(STEP_MS);
    }
  });

const prepare = (stage: Stage, { name, data }: Variant, id: string) =>
  Effect.gen(function* () {
    const { wire, script } = stage;
    if (!script.given) return data;
    wire.begin({ id, given: true });
    const given = yield* Effect.tryPromise({
      try: async () => script.given?.(id, data),
      catch: (cause) =>
        new TinfraError('scenario_failed', `${name}: "given" failed: ${brief(cause)}`, { cause }),
    });
    yield* settle(stage);
    return given;
  });

const breaksSomething = ({ twice, plan }: How) => twice === true || plan !== undefined;

/** Runs the scenario once, with a new id, breaking what `how` says. */
export const runAttempt = (stage: Stage, variant: Variant, how: How) =>
  Effect.gen(function* () {
    const { wire, script, patience } = stage;
    const id = `t${randomBytes(6).toString('hex')}`;
    const data = yield* prepare(stage, variant, id);
    const attempt = wire.begin({ ...how, id });
    const client = actAsClient(() => script.run(id, data));
    const clients = yield* Effect.all(how.twice ? [client, client] : [client], {
      concurrency: 'unbounded',
    });
    const failed = clients.every(({ ok }) => !ok);
    if (failed && breaksSomething(how)) {
      yield* settle(stage);
      clients.push(yield* client);
    }
    yield* settle(stage);
    if (how.plan?.fault === 'reply lost' && attempt.broke) {
      // Whoever repeats this call does it later: checking now would miss it.
      yield* waitUntil(() => repeated(attempt), patience);
      yield* settle(stage);
    }
    // What `check` calls is not part of the attempt.
    yield* wire.end;
    const problem =
      failed && !breaksSomething(how)
        ? undefined
        : yield* checkPatiently(() => script.check(id, data), patience);
    // The id is different in every attempt, and would hide that two of them ended the same way.
    const hide = (text: string) => text.replaceAll(id, '‹id›');
    const outcome: Outcome = {
      clients: clients.map((one) => ({ ...one, said: hide(one.said) })),
      calls: attempt.calls,
      broke: attempt.broke,
      ...(problem && { problem: { ...problem, wrong: hide(problem.wrong) } }),
    };
    return outcome;
  });

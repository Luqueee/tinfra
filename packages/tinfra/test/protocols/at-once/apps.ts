import { setTimeout } from 'node:timers/promises';
import type { AtOnceScenario } from '../../../src/protocols/at-once';
import { TinfraError } from '../../../src/runtime/resources';

/** Long enough for an operation sent at once to start before the other one ends. */
export const pause = (ms = 20) => setTimeout(ms);

export const failure = (run: Promise<void>): Promise<TinfraError> =>
  run.then(
    () => {
      throw new Error('atOnce resolved');
    },
    (error: unknown) => {
      if (error instanceof TinfraError) return error;
      throw error;
    },
  );

/** A scenario that creates data, so that `given` can be counted. */
export type Creating<Given> = AtOnceScenario<Given> &
  Required<Pick<AtOnceScenario<Given>, 'given'>>;

/** Counts what `atOnce` asked a scenario to do. */
export function counted<Given>(scenario: Creating<Given>) {
  const count = { given: 0, started: 0, read: 0 };
  const run = Object.entries(scenario.run).map(
    ([name, operation]) =>
      [
        name,
        (id: string, data: Given) => {
          count.started++;
          return operation(id, data);
        },
      ] as const,
  );
  const tracked: AtOnceScenario<Given> = {
    ...scenario,
    given: (id) => {
      count.given++;
      return scenario.given(id);
    },
    run: Object.fromEntries(run),
    read: (id, data) => {
      count.read++;
      return scenario.read(id, data);
    },
  };
  return { count, scenario: tracked };
}

const leaveNow = async (members: Set<string>, name: string) => {
  const last = members.size === 1;
  await pause();
  if (last) return new Response('the last member stays', { status: 409 });
  members.delete(name);
  return new Response('left');
};

/** The last member of a team may not leave. */
export function team({ locked }: { readonly locked: boolean }): Creating<Set<string>> {
  let queue: Promise<unknown> = Promise.resolve();
  const leave = (members: Set<string>, name: string) => {
    if (!locked) return leaveNow(members, name);
    const done = queue.then(() => leaveNow(members, name));
    queue = done;
    return done;
  };
  return {
    given: () => new Set(['ana', 'leo']),
    run: {
      'ana leaves': (_, members) => leave(members, 'ana'),
      'leo leaves': (_, members) => leave(members, 'leo'),
    },
    read: (_, members) => [...members],
  };
}

interface Page {
  title: string;
  body: string;
}

/** Two people edit different fields of one page. */
export function page({ merges }: { readonly merges: boolean }): Creating<Page> {
  const edit = async (stored: Page, change: Partial<Page>) => {
    const copy = { ...stored };
    await pause();
    Object.assign(stored, merges ? change : { ...copy, ...change });
  };
  return {
    given: () => ({ title: 'Draft', body: '' }),
    run: {
      'ana renames': (_, stored) => edit(stored, { title: 'Plan' }),
      'leo writes': (_, stored) => edit(stored, { body: 'Hello' }),
    },
    read: (_, stored) => ({ ...stored }),
  };
}

/** `given` runs this many times while `atOnce` learns the two orders. Attempts start at 1. */
const LEARNING = 4;

function unset() {}

/** `Promise.withResolvers`, which the configured `lib` does not declare. */
function deferred() {
  let resolve = unset;
  const promise = new Promise<void>((settle) => {
    resolve = () => settle();
  });
  return { promise, resolve };
}

export interface Counter {
  readonly attempt: number;
  readonly first: { readonly promise: Promise<void>; readonly resolve: () => void };
  source: string;
  identifier: string;
}

/** At once, the change that is not `first` waits for the one that is. No attempt depends on luck. */
async function inTurn(data: Counter, first: boolean, change: () => Response) {
  if (data.attempt > 0 && !first) await data.first.promise;
  const answer = change();
  data.first.resolve();
  return answer;
}

/**
 * The source of a counter cannot change after its identifier: `refusal` answers that. At once, the
 * source arrives second in the attempts that `late` accepts.
 */
export function counter(
  refusal: (attempt: number, id: string) => Response,
  late = (attempt: number) => attempt <= 39,
): Creating<Counter> {
  let rounds = 0;
  return {
    given: () => ({
      attempt: ++rounds - LEARNING,
      first: deferred(),
      source: 'a',
      identifier: 'x',
    }),
    run: {
      'change source': (id, data) =>
        inTurn(data, !late(data.attempt), () => {
          if (data.identifier !== 'x') return refusal(data.attempt, id);
          data.source = 'b';
          return new Response();
        }),
      'change identifier': (_, data) =>
        inTurn(data, late(data.attempt), () => {
          data.identifier = 'y';
          return new Response();
        }),
    },
    read: (_, { source, identifier }) => ({ source, identifier }),
  };
}

interface Seat {
  readonly attempt: number;
  readonly asked: Set<string>;
  owner?: string;
}

/**
 * One seat for two people. Sent at once, both are first told `busy` and nothing happens, so both
 * are sent again: `ana books` gets the seat and `leo books` is told `taken`.
 */
export function seat(answer: { readonly busy: number; readonly taken: number }): Creating<Seat> {
  let rounds = 0;
  const book = (data: Seat, name: string) => {
    if (data.attempt > 0 && !data.asked.has(name)) {
      data.asked.add(name);
      return new Response(null, { status: answer.busy });
    }
    if (data.owner === undefined) {
      data.owner = name;
      return new Response();
    }
    return new Response(null, { status: data.attempt > 0 ? answer.taken : 409 });
  };
  return {
    given: () => ({ attempt: ++rounds - LEARNING, asked: new Set<string>() }),
    run: {
      'ana books': (_, data) => book(data, 'ana'),
      'leo books': (_, data) => book(data, 'leo'),
    },
    read: (_, data) => data.owner,
  };
}

/** Adds to a total, and answers `status` to whoever arrives while another addition runs. */
export function total(crowding: {
  readonly status: number;
  readonly applies: boolean;
}): Creating<{ value: number }> {
  const { status, applies } = crowding;
  let inFlight = 0;
  const add = async (sum: { value: number }, amount: number) => {
    const crowded = inFlight++ > 0;
    await pause();
    inFlight--;
    if (!crowded || applies) sum.value += amount;
    return new Response(null, { status: crowded ? status : 200 });
  };
  return {
    given: () => ({ value: 0 }),
    run: {
      'add one': (_, sum) => add(sum, 1),
      'add ten': (_, sum) => add(sum, 10),
    },
    read: (_, sum) => sum.value,
  };
}

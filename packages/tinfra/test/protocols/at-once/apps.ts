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

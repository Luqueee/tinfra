import type {
  Actor,
  Decision,
  Expected,
  OperationId,
  RunResult,
  Scenario,
} from '../../../../src/runtime/simulation';

export const limits = { maxSteps: 100, stallTimeoutMs: 5000 };
/** For runs where the stall itself is the subject. */
export const short = { maxSteps: 100, stallTimeoutMs: 80 };

export const never = () => new Promise<never>(() => {});
export const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
export async function microtasks(count: number) {
  for (let index = 0; index < count; index++) await Promise.resolve();
}

export function scenarioOf(actors: Readonly<Record<string, Actor>>): Scenario<null> {
  return { setup: () => null, actors: () => actors, check: () => {} };
}

export const op = (actor: string, operation: string, occurrence = 1): OperationId => ({
  actor,
  operation,
  occurrence,
});
export const pick = (...ids: readonly OperationId[]): Expected[] =>
  ids.map((selected) => ({ selected }));
export const replay = (journal: readonly Decision[]): Expected[] =>
  journal.map(({ selected, enabled }) => ({ selected, enabled }));
export const show = (journal: readonly Decision[]) =>
  journal.map(
    ({ selected }) => `${selected.actor}.${selected.operation}:${selected.occurrence.toString()}`,
  );

export function summary(result: RunResult) {
  return {
    status: result.status,
    ...('actor' in result ? { actor: result.actor } : {}),
    ...('phase' in result ? { phase: result.phase } : {}),
    journal: show(result.journal),
    outcomes: result.journal.map((decision) => decision.outcome),
    unfinished: result.unfinished,
  };
}

interface Subscription {
  status: 'active' | 'expired';
  expiresAt: number;
  version: number;
}

/** A worker expires what it read as expired while a renewal extends it. */
export function subscription(versionChecked: boolean): Scenario<Subscription> {
  return {
    setup: () => ({ status: 'active', expiresAt: 10, version: 1 }),
    actors: (state) => ({
      expiry: async ({ step }) => {
        const read = await step('read', () => ({ ...state }));
        if (read.expiresAt > 20) return;
        await step('write', () => {
          if (!versionChecked || state.version === read.version) state.status = 'expired';
        });
      },
      renewal: async ({ step }) => {
        await step('write', () => {
          state.expiresAt = 100;
          state.status = 'active';
          state.version++;
        });
      },
    }),
    check: (state) => {
      if (state.expiresAt === 100 && state.status === 'expired')
        throw new Error('expired after renewal');
    },
  };
}
export const racingOrder = pick(
  op('expiry', 'read'),
  op('renewal', 'write'),
  op('expiry', 'write'),
);

export function withdrawals(): Scenario<{ balance: number; done: number }> {
  return {
    setup: () => ({ balance: 100, done: 0 }),
    actors: (state) => {
      const withdraw: Actor = async ({ step }) => {
        const balance = await step('read', () => state.balance);
        if (balance < 80) return;
        await step('withdraw', () => {
          state.balance = balance - 80;
          state.done++;
        });
      };
      return { alice: withdraw, bob: withdraw };
    },
    check: (state) => {
      if (state.done > 1) throw new Error('withdrew twice');
    },
  };
}
export const bothReadFirst = pick(op('alice', 'read'), op('bob', 'read'));

async function arrive() {
  const amount = Math.floor(Math.random() * 4);
  if (amount === 3) await turn();
  else await microtasks(amount);
}

/** The same scenario with every actor reaching each of its steps after a random delay. */
export function jittered<State>(scenario: Scenario<State>): Scenario<State> {
  return {
    setup: () => scenario.setup(),
    check: (state) => scenario.check(state),
    actors: (state) =>
      Object.fromEntries(
        Object.entries(scenario.actors(state)).map(([name, actor]): [string, Actor] => [
          name,
          async (context) => {
            await arrive();
            await actor({
              ...context,
              step: async (operation, execute) => {
                await arrive();
                return context.step(operation, execute);
              },
            });
          },
        ]),
      ),
  };
}

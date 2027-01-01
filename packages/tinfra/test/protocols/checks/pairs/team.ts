import { setTimeout as pause } from 'node:timers/promises';
import { concurrency, CheckError } from '../../../../src/protocols/checks';
import type { CheckContext, Fault } from '../../../../src/protocols/checks';
import { answer } from '../fakes';

/** A team that must keep one member: the guard is safe only when nothing comes in between. */
export function teams(guard: 'atomic' | 'check-then-act') {
  const members = new Map<string, Set<string>>();
  const calls = { count: 0 };
  return {
    calls,
    given: ({ id }: CheckContext) => {
      members.set(id, new Set(['ana', 'leo']));
      return id;
    },
    leave: async (id: string, who: string) => {
      calls.count += 1;
      const team = members.get(id);
      const alone = team?.size === 1;
      // A real wait: it is the window in which the other departure reads the same team.
      if (guard === 'check-then-act') await pause(25);
      if (guard === 'atomic' ? team?.size === 1 : alone) return answer(409);
      team?.delete(who);
      return answer(200);
    },
    left: (id: string) => [...(members.get(id) ?? [])].toSorted(),
  };
}

export interface Options {
  readonly attempts?: number;
  readonly faults?: Fault;
  readonly signal?: AbortSignal;
  readonly budget?: { readonly maxScenarios?: number; readonly timeoutMs?: number };
}

export function lastMember(team: ReturnType<typeof teams>, options: Options = {}) {
  return concurrency({
    cases: { two: undefined },
    given: team.given,
    run: {
      ana: ({ data }) => team.leave(data, 'ana'),
      leo: ({ data }) => team.leave(data, 'leo'),
    },
    read: ({ data }) => team.left(data).length,
    attempts: 8,
    ...options,
  });
}

/** The `CheckError` that a check rejects with. */
export async function rejection(check: Promise<unknown>): Promise<CheckError> {
  const error: unknown = await check.then(
    () => new Error('the check passed'),
    (thrown: unknown) => thrown,
  );
  if (CheckError.is(error)) return error;
  throw error;
}

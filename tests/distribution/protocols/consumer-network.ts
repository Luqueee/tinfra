import { open } from 'tinfra';
import { check, CheckError } from 'tinfra/checks';
import type { Attempt, Budget, CheckContext, CheckReport, Checks, WithData } from 'tinfra/checks';
import { http } from 'tinfra/protocols';
import { network } from 'tinfra/resources';
import type { Network, NetworkOptions } from 'tinfra/resources';

const bank = () => new Response();
const options: NetworkOptions<'bank'> = { services: { bank }, ports: { bank: 4101 } };
const budget: Budget = { maxScenarios: 20 };

const order = {
  given: async ({ input }: { readonly input: { total: number } }) => input.total,
  run: ({ id, data }: WithData<number>) => fetch(`http://localhost/${id}/${data}`),
};

const checks: Checks = check;
export const named = ({ id }: CheckContext): string => `order-${id}`;
export const failure = (error: unknown) => (CheckError.is(error) ? error.report : undefined);

export const retried = (attempt: Attempt<Response>): boolean => attempt.kind === 'transport';

export async function buys(): Promise<readonly CheckReport[]> {
  await using net: Network<'bank'> = await open(network(options));
  const faults = http.faults(net);
  const once = await checks.idempotency({
    ...order,
    cases: { one: { total: 1 } },
    verify: () => {},
  });
  const broken = await check.resilience({
    ...order,
    input: { total: 2 },
    faults,
    retryOnce: retried,
    vary: { count: 3, seed: 1 },
    budget,
    verify: ({ result }) => result.status < 500,
  });
  const raced = await checks.concurrency({
    cases: { one: { total: 3 } },
    given: order.given,
    run: {
      ana: async ({ data }) => data,
      leo: async () => 'done' as const,
    },
    read: ({ data, results }) => [data, results.ana.toFixed(), results.leo],
    verify: ({ results, state }) => state.length > 0 && results.leo === 'done',
    faults,
    attempts: 2,
    budget,
  });
  return [once, broken, raced];
}

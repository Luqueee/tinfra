import { open } from 'tinfra';
import type { Fragile, SurvivalReport, SurvivalScenario, SurvivalTry, TinfraError } from 'tinfra';
import { network } from 'tinfra/resources';
import type { Network, NetworkOptions } from 'tinfra/resources';

const bank = () => new Response();
const options: NetworkOptions<'bank'> = { services: { bank }, ports: { bank: 4101 } };
const scenario: SurvivalScenario<{ total: number }> = {
  example: { total: 1 },
  changes: 10,
  seed: 1,
  run: (id, { total }) => fetch(`http://localhost/${id}/${total}`),
  check: (id) => id !== '',
};

export async function check(): Promise<readonly SurvivalTry[]> {
  await using net: Network<'bank'> = await open(network(options));
  const report: SurvivalReport = await net.survives({
    ...scenario,
    given: () => ({ total: 2 }),
  });
  return report.tries;
}

export const isTinfraError = (error: Fragile): TinfraError => error;

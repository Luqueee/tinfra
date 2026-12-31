import { TinfraError } from '../../../errors';
import { select } from '../../../execution/graph';
import type { Environment } from '../../../resources';
import type { SessionOutputs } from '../../types';
import type { Acquired } from './acquire';

/** Uses the outputs of resources that a host process acquired; nothing is started or released. */
export function attach(
  environment: Environment,
  roots: readonly string[],
  outputs: SessionOutputs,
): Acquired {
  const needed = Object.keys(select(environment, roots));
  const missing = needed.filter((name) => !Object.hasOwn(outputs, name));
  if (missing.length > 0)
    throw new TinfraError(
      'missing_resource',
      `The host did not acquire: ${missing.join(', ')}; add them to its names`,
    );
  return {
    outputs: Object.fromEntries(Object.entries(outputs).filter(([name]) => needed.includes(name))),
    kept: async () => [],
    release: async () => {},
  };
}

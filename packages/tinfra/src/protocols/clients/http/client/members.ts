// The members of `http`: declarations of functions, so a `declaration: true` consumer can name them.
import type { HttpContract } from '../../../contracts/http';
import { createOperationClient } from './operation';
import type { HttpClient, HttpCredentials } from './types';

export { defineOperations as define, mergeOperations as merge } from '../../../contracts/http';
export { createOperationClient as client, operationTransport as transport } from './operation';
export { httpFaults as faults } from '../../../network';

/**
 * A managed client of `contract` on an `http` endpoint of the bound resource, `url` unless
 * `endpoint` names another one.
 */
export function bind<const TContract extends HttpContract, const TEndpoint extends string = never>(
  contract: TContract,
  options: { readonly endpoint?: TEndpoint; readonly credentials?: HttpCredentials } = {},
) {
  const { endpoint: name, credentials } = options;
  const create = async (
    outputs: Readonly<Record<string, string>>,
  ): Promise<HttpClient<TContract>> => {
    const baseUrl = outputs[name ?? 'url'];
    if (baseUrl === undefined)
      throw new TypeError(`The HTTP client needs the output "${name ?? 'url'}"`);
    return createOperationClient({ baseUrl, contract, ...(credentials ? { credentials } : {}) });
  };
  const endpoint: { readonly protocol: 'http'; readonly name?: TEndpoint } = {
    protocol: 'http',
    ...(name === undefined ? {} : { name }),
  };
  return Object.assign(create, { endpoint });
}

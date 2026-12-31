import { TinfraError } from '../../errors';

const protocol = /^[a-z][a-z0-9+.-]*$/;

/** Whether `value` names a protocol: lower case, such as `http`, `grpc` or `redis`. */
export function isProtocol(value: unknown): value is string {
  return typeof value === 'string' && protocol.test(value);
}

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isEndpoint = (value: unknown): boolean =>
  isObject(value) &&
  Object.keys(value).every((key) => key === 'protocol') &&
  isProtocol(Reflect.get(value, 'protocol'));

function invalid(why: string): never {
  throw new TinfraError('invalid_options', why);
}

/** Rejects metadata that describes no address of the resource; names keys and never values. */
export function checkEndpointMetadata(endpoints: unknown, addresses: readonly string[]): void {
  if (endpoints === undefined) return;
  if (!isObject(endpoints)) invalid('`endpoints` must be an object');
  for (const [name, endpoint] of Object.entries(endpoints)) {
    if (!addresses.includes(name))
      invalid(`Endpoint "${name}" is not an address this resource offers`);
    if (!isEndpoint(endpoint))
      invalid(`Endpoint "${name}" takes only a protocol in lower case, such as "http" or "grpc"`);
  }
}

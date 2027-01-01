import { TinfraError } from '../../errors';
import { isProtocol } from '../../resources';
import type { Resource } from '../../resources';
import { clientOf } from './client';
import type { ClientOptions, ResourceClientFactory } from './client';

/** One client a binding asked for. */
export interface BoundClient {
  /** Absent for the primary `client`. */
  readonly alias?: string;
  readonly create: ResourceClientFactory;
  /** Why `resource` cannot serve it; asked at planning, before anything is acquired. */
  readonly refuses?: (resource: Resource) => string | undefined;
}

type Refusal = NonNullable<BoundClient['refuses']>;

function invalid(message: string): never {
  throw new TinfraError('invalid_binding', message);
}

/** The protocol `value` declares, if it has that form: anything else is never repeated. */
function protocolOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const protocol: unknown = Reflect.get(value, 'protocol');
  return isProtocol(protocol) ? protocol : undefined;
}

function checkFactory(factory: unknown, what: string): asserts factory is object {
  if (typeof factory !== 'function') invalid(`${what} has to be a client factory function`);
}

/** The endpoint a factory states it needs; a plain factory states none and takes any resource. */
function requirementOf(factory: object) {
  const requirement: unknown = Reflect.get(factory, 'endpoint');
  if (requirement === undefined) return undefined;
  const protocol = protocolOf(requirement);
  const name: unknown = protocol && Reflect.get(Object(requirement), 'name');
  if (!protocol || !(name === undefined || (typeof name === 'string' && name !== '')))
    invalid(
      'The endpoint of a client factory is { protocol, name? }: a protocol in lower case, such as "http", and a name that is not empty',
    );
  return { protocol, name: name ?? 'url' };
}

/** Why a resource lacks the endpoint the factory of a client needs. */
function endpointRefusal(factory: unknown, what: string): Refusal | undefined {
  checkFactory(factory, what);
  const requirement = requirementOf(factory);
  if (!requirement) return undefined;
  const { protocol, name } = requirement;
  return ({ endpoints }) => {
    const declared =
      endpoints && Object.hasOwn(endpoints, name) ? protocolOf(endpoints[name]) : undefined;
    if (declared === protocol) return undefined;
    const found =
      declared === undefined
        ? `no endpoint with that name; declare it with endpoints: { ${name}: { protocol: '${protocol}' } }`
        : `it as ${declared}`;
    return `it needs the ${protocol} endpoint "${name}", and the resource declares ${found}`;
  };
}

// What the clients Tinfra writes itself need of a resource.
const needsUrl: Refusal = ({ provider }) =>
  provider.outputs.includes('url') ? undefined : 'A resource with a contract needs a url';
const needsStore: Refusal = ({ store }) =>
  store ? undefined : 'This resource offers no key-value client';

/** What the primary client of these options needs of its resource. */
function primaryRefusal(options: ClientOptions): Refusal | undefined {
  if (options.client !== undefined) return endpointRefusal(options.client, '`client`');
  if (options.contract) return needsUrl;
  return needsStore;
}

function primaryClient(options: ClientOptions): readonly BoundClient[] {
  // Before `clientOf`, which takes a falsy `client` for none.
  if (options.client !== undefined) checkFactory(options.client, '`client`');
  const create = clientOf(options);
  if (!create) return [];
  const refuses = primaryRefusal(options);
  return [{ create, ...(refuses ? { refuses } : {}) }];
}

function namedClients(clients: ClientOptions['clients']): readonly BoundClient[] {
  if (clients === undefined) return [];
  // JavaScript and `any` can pass anything here.
  const given: unknown = clients;
  if (typeof given !== 'object' || given === null || Array.isArray(given))
    invalid('`clients` maps each alias to a client factory');
  return Object.entries(clients).map(([alias, factory]) => {
    if (alias === '') invalid('An alias of `clients` cannot be empty');
    const refuses = endpointRefusal(factory, `The client "${alias}"`);
    return {
      alias,
      create: (outputs, _resource, context) => factory(outputs, context),
      ...(refuses ? { refuses } : {}),
    };
  });
}

/** Options that moved to the declaration of the resource; silently ignoring them would lose types. */
function checkMoved(options: ClientOptions) {
  for (const option of ['schema', 'documents'])
    if (Reflect.get(options, option) !== undefined)
      invalid(
        `The binding option \`${option}\` is gone: declare \`schema\`, or \`database\` and \`collections\`, on the resource`,
      );
}

/** The clients a binding's options ask for: the primary one first, then each alias. */
export function boundClients(options: ClientOptions | undefined): readonly BoundClient[] {
  if (!options) return [];
  checkMoved(options);
  return [...primaryClient(options), ...namedClients(options.clients)];
}

/**
 * The clients to make for a binding on `resource`. Without a primary one of its own, the data client
 * the resource offers comes first; a borrowed resource offers none.
 */
export function clientsFor(
  resource: Resource,
  bound: readonly BoundClient[] = [],
): readonly BoundClient[] {
  const { dataClient } = resource;
  if (!dataClient || bound.some(({ alias }) => alias === undefined)) return bound;
  const primary: BoundClient = {
    create: (outputs, _resource, context) => dataClient(outputs, context),
  };
  return [primary, ...bound];
}

/**
 * `client` and `clients` are the names a test reads its clients under, so no output may take them,
 * and each endpoint of a resource is one of its outputs with a protocol.
 */
function outputRefusal(resource: Resource): string | undefined {
  const { outputs } = resource.provider;
  const reserved = outputs.find((output) => output === 'client' || output === 'clients');
  if (reserved) return `"${reserved}" is a reserved name, so no resource can have that output`;
  // Any provider can describe a resource, so nothing about the shape is taken for granted.
  const endpoints: unknown = resource.endpoints;
  if (endpoints === undefined) return undefined;
  if (typeof endpoints !== 'object' || endpoints === null || Array.isArray(endpoints))
    return 'the endpoints of the resource have to map output names to protocols';
  for (const [name, endpoint] of Object.entries(endpoints)) {
    // A name that is no output is not repeated: it can be anything, such as an address.
    if (!outputs.includes(name)) return 'every endpoint has to be named after one of its outputs';
    if (!protocolOf(endpoint))
      return `endpoint "${name}" needs a protocol in lower case, such as "http" or "tcp"`;
  }
  return undefined;
}

/**
 * Why `resource` cannot serve what its binding asks for. Planning asks it, so that nothing is
 * acquired for a binding that would fail afterwards.
 */
export function clientRefusal(
  resource: Resource,
  clients: readonly BoundClient[] = [],
): string | undefined {
  const reserved = outputRefusal(resource);
  if (reserved) return reserved;
  for (const { alias, refuses } of clients) {
    const why = refuses?.(resource);
    if (why) return `${alias === undefined ? 'client' : `client "${alias}"`}: ${why}`;
  }
  return undefined;
}

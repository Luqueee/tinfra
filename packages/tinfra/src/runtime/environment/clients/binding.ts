import { TinfraError } from '../../errors';
import { isProtocol, OPERATIONS } from '../../resources';
import type { Operations, Resource } from '../../resources';
import type { ClientOptions, ResourceClientFactory } from './client';

/** One client a binding asked for. */
export interface BoundClient {
  /** Absent for the primary `client`. */
  readonly alias?: string;
  readonly create: ResourceClientFactory;
  /** The view of the client that one consumer gets; see `ClientFactory.scoped`. */
  readonly scoped?: (client: unknown, context: { readonly signal: AbortSignal }) => unknown;
  /** Why `resource` cannot serve it; asked at planning, before anything is acquired. */
  readonly refuses?: (resource: Resource) => string | undefined;
  /** What the factory knows its operations to be, by which `allow.faults` names them. */
  readonly operations?: Operations;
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

/** The operations a factory of Tinfra states: those of its contract. */
function operationsOf(factory: object): Pick<BoundClient, 'operations'> {
  // Only `bind` and `bindGenerated` of Tinfra write the symbol.
  const stating: { readonly [OPERATIONS]?: Operations } = factory;
  const operations = stating[OPERATIONS];
  return operations ? { operations } : {};
}

/** The `scoped` a factory states, called on the factory. */
function viewOf(factory: unknown, what: string): Pick<BoundClient, 'scoped'> {
  const scoped: unknown =
    factory === undefined ? undefined : Reflect.get(Object(factory), 'scoped');
  if (scoped === undefined) return {};
  if (typeof scoped !== 'function') invalid(`The \`scoped\` of ${what} has to be a function`);
  return {
    scoped: (client, context): unknown => Reflect.apply(scoped, factory, [client, context]),
  };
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

function primaryClient(options: ClientOptions): readonly BoundClient[] {
  const factory = options.client;
  if (factory === undefined) return [];
  const refuses = endpointRefusal(factory, '`client`');
  const create: ResourceClientFactory = (outputs, _resource, context) => factory(outputs, context);
  const stated = { ...viewOf(factory, '`client`'), ...operationsOf(factory) };
  return [{ create, ...stated, ...(refuses ? { refuses } : {}) }];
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
      ...viewOf(factory, `the client "${alias}"`),
      ...operationsOf(factory),
      ...(refuses ? { refuses } : {}),
    };
  });
}

/** The clients a binding's options ask for: the primary one first, then each alias. */
export function boundClients(options: ClientOptions | undefined): readonly BoundClient[] {
  if (!options) return [];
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
    ...viewOf(dataClient, 'the data client'),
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

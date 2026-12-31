import { isAbsolute, posix, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import { stopTimeoutOf } from '../containers';
import type { ContainerSpec } from '../containers';
import type { Address, ContainerOptions, Endpoints } from './container-options';
import { checkReady, invalid } from './readiness';

const accepted = [
  'image',
  'build',
  'pull',
  'endpoints',
  'network',
  'mounts',
  'capAdd',
  'capDrop',
  'stopTimeoutMs',
  'env',
  'command',
  'ready',
  'afterReady',
  'expose',
];

const capability = /^(?!CAP_)[A-Z][A-Z0-9_]*$/;
const protocol = /^[a-z][a-z0-9+.-]*$/;
/** Outputs that a binding with clients adds under these names. */
const reserved = ['client', 'clients'];

const isRecord = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): boolean =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

/** Names the keys and never the values, which may be secrets. */
function onlyKeys(value: object, keys: readonly string[], what: string): void {
  const unknown = Object.entries(value)
    .filter(([key, entry]) => entry !== undefined && !keys.includes(key))
    .map(([key]) => `"${key}"`);
  if (unknown.length > 0) invalid(`${what} does not take ${unknown.join(', ')}`);
}

function checkObjects({ build, env, endpoints, expose, ready }: ContainerOptions): void {
  for (const [name, value] of Object.entries({ build, env, endpoints, expose, ready }))
    if (value !== undefined && !isRecord(value)) invalid(`"${name}" must be an object`);
}

function checkLists({ mounts, command, capAdd, capDrop }: ContainerOptions): void {
  if (mounts !== undefined && !Array.isArray(mounts)) invalid('"mounts" must be a list');
  for (const [name, value] of Object.entries({ command, capAdd, capDrop }))
    if (value !== undefined && !isStrings(value)) invalid(`"${name}" must be a list of strings`);
}

function checkFunctions({ expose, afterReady }: ContainerOptions): void {
  const functions = { ...expose, ...(afterReady === undefined ? {} : { afterReady }) };
  for (const [name, value] of Object.entries(functions))
    if (typeof value !== 'function') invalid(`"${name}" must be a function`);
}

function checkImage({ image, build, pull }: ContainerOptions): void {
  if ((image === undefined) === (build === undefined))
    invalid('A container needs exactly one of image and build');
  if (build !== undefined && pull !== undefined) invalid('pull applies to an image, not to build');
  const source: unknown = build === undefined ? image : build.context;
  if (typeof source !== 'string' || source === '')
    invalid(`"${build === undefined ? 'image' : 'build.context'}" must be a non-empty string`);
  if (pull !== undefined && !['always', 'missing', 'never'].includes(pull))
    invalid('pull is "always", "missing" or "never"');
}

function checkCapabilities(flag: string, names: readonly string[] | undefined): void {
  for (const name of names ?? [])
    if (!capability.test(name))
      invalid(`${flag} "${name}" must be a capability name without "CAP_", such as SYS_ADMIN`);
}

type Mount = NonNullable<ContainerOptions['mounts']>[number];

function checkBind({ source, readOnly }: Extract<Mount, { type: 'bind' }>): void {
  if (typeof source !== 'string' || source === '' || source.includes('\0'))
    invalid('A bind mount needs a source, a path of the host');
  if (readOnly !== undefined && typeof readOnly !== 'boolean') invalid('readOnly is true or false');
}

function checkMount(mount: Mount): void {
  const type: unknown = mount?.type;
  if (type !== 'bind' && type !== 'volume')
    invalid('Each of "mounts" has the type "bind" or "volume"');
  const bind = mount.type === 'bind' ? ['source', 'readOnly'] : [];
  onlyKeys(mount, ['type', 'target', ...bind], `A ${type} mount`);
  if (mount.type === 'bind') checkBind(mount);
}

/** The target as the engines read it: "/data/" and "/tmp/../data" are "/data". */
function targetOf({ target }: Mount): string {
  if (typeof target !== 'string' || !target.startsWith('/') || /[:\0]/.test(target))
    invalid('A mount target must be an absolute path without ":" or NUL');
  const path = posix.resolve(target);
  if (path === '/') invalid('A mount cannot cover the root of the container');
  return path;
}

function checkMounts({ mounts = [] }: ContainerOptions): void {
  const targets = new Set<string>();
  for (const mount of mounts) {
    checkMount(mount);
    const path = targetOf(mount);
    if (targets.has(path)) invalid(`Container path "${path}" is mounted twice`);
    targets.add(path);
  }
}

function checkPort(port: unknown, what: string): void {
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535)
    invalid(`${what} must be an integer from 1 to 65535`);
}

function checkEndpoint(name: string, endpoint: Endpoints[string]): void {
  if (!isRecord(endpoint)) invalid(`Endpoint "${name}" must be an object`);
  if (typeof endpoint.protocol !== 'string' || !protocol.test(endpoint.protocol))
    invalid(`Endpoint "${name}" needs a protocol in lower case, such as "http" or "tcp"`);
  onlyKeys(endpoint, ['protocol', 'port', 'hostPort'], `Endpoint "${name}"`);
  checkPort(endpoint.port, `The port of endpoint "${name}"`);
  if (endpoint.hostPort !== undefined)
    checkPort(endpoint.hostPort, `The hostPort of endpoint "${name}"`);
}

/** Each endpoint on its own, and the pinned host ports against each other. */
function checkEndpoints({ endpoints = {}, network }: ContainerOptions): void {
  const asked = new Map<number, number>();
  const taken = new Map<number, number>();
  for (const [name, endpoint] of Object.entries(endpoints)) {
    checkEndpoint(name, endpoint);
    const { port, hostPort } = endpoint;
    if (hostPort === undefined) continue;
    if (network === 'host') invalid(`Endpoint "${name}" cannot set hostPort with network "host"`);
    if ((asked.get(port) ?? hostPort) !== hostPort)
      invalid(`Endpoints on container port ${port} ask for different host ports`);
    if ((taken.get(hostPort) ?? port) !== port)
      invalid(`Host port ${hostPort} is asked for by two container ports`);
    asked.set(port, hostPort);
    taken.set(hostPort, port);
  }
}

function checkOutputs({ endpoints = {}, expose = {} }: ContainerOptions): void {
  const names = [...Object.keys(endpoints), ...Object.keys(expose)];
  const clash = names.find((name) => name === '' || reserved.includes(name));
  if (clash !== undefined) invalid(`Container output "${clash}" is reserved`);
  const ports = new Set(Object.values(endpoints).map(({ port }) => port));
  for (const name of Object.keys(expose)) {
    if (Object.hasOwn(endpoints, name) || ports.size === 1) continue;
    invalid(
      ports.size === 0
        ? `Container output "${name}" needs an endpoint`
        : `Container output "${name}" could come from several ports: name it after an endpoint`,
    );
  }
}

/** Rejects what no engine should be asked to run: the same message whichever engine is used. */
export function checkDeclaration(options: ContainerOptions): void {
  if (!isRecord(options)) invalid('container() takes an object of options');
  onlyKeys(options, accepted, 'container()');
  // What callers without types can get wrong, before anything reads into the options.
  checkObjects(options);
  checkLists(options);
  checkFunctions(options);
  checkImage(options);
  if (options.network !== undefined && options.network !== 'host')
    invalid('Unsupported network: only "host"');
  checkCapabilities('capAdd', options.capAdd);
  checkCapabilities('capDrop', options.capDrop);
  stopTimeoutOf(options.stopTimeoutMs);
  checkMounts(options);
  checkEndpoints(options);
  checkOutputs(options);
  checkReady(options.ready ?? { type: 'tcp' }, options.endpoints);
}

/** Mounts with the host paths made absolute; a relative one is resolved against the working directory. */
export async function resolveMounts(
  mounts: ContainerOptions['mounts'],
): Promise<ContainerSpec['mounts']> {
  if (mounts === undefined) return undefined;
  return Promise.all(
    mounts.map(async (mount) => {
      if (mount.type === 'volume') return mount;
      const source = isAbsolute(mount.source) ? mount.source : resolve(mount.source);
      // Engines take "source:target": past a drive letter, a colon would change what is mounted.
      if (source.replace(/^[a-z]:/i, '').includes(':'))
        invalid(`Bind host path ${source} must not contain ":"`);
      // Docker creates a missing source as a root-owned directory, hiding the typo behind a start.
      await stat(source).catch(() => {
        throw new Error(`Bind host path ${source} does not exist`);
      });
      return { ...mount, source };
    }),
  );
}

/** The ports an engine publishes: one per container port, however many endpoints name it. */
export function publication({
  endpoints = {},
  network,
}: ContainerOptions): Pick<ContainerSpec, 'ports' | 'hostPorts'> {
  if (network === 'host') return { ports: [] };
  const declared = Object.values(endpoints);
  const pinned = declared.flatMap(({ port, hostPort }) =>
    hostPort === undefined ? [] : [[port, hostPort] as const],
  );
  return {
    ports: [...new Set(declared.map(({ port }) => port))],
    ...(pinned.length === 0 ? {} : { hostPorts: Object.fromEntries(pinned) }),
  };
}

/** The names of the outputs: each endpoint and each key of `expose`, once. */
export function outputNames({ endpoints = {}, expose = {} }: ContainerOptions): string[] {
  return [...new Set([...Object.keys(endpoints), ...Object.keys(expose)])];
}

/** `http` and `https` endpoints are URLs; what other protocols take is the address alone. */
function urlOf(spoken: string, { host, port }: Address): string {
  return spoken === 'http' || spoken === 'https'
    ? `${spoken}://${host}:${port}`
    : `${host}:${port}`;
}

/**
 * The outputs of a started container. A key of `expose` named after an endpoint replaces its value;
 * any other derives from the only published port, which `checkDeclaration` made sure there is.
 *
 * @param at - Where a container port is reached from the test process.
 */
export function outputsOf(
  { endpoints = {}, expose = {} }: ContainerOptions,
  at: (port: number) => Address,
): Record<string, string> {
  const named = Object.entries(endpoints).map(([name, endpoint]) => {
    const address = at(endpoint.port);
    const build = Object.hasOwn(expose, name) ? expose[name] : undefined;
    return [name, build ? build(address) : urlOf(endpoint.protocol, address)] as const;
  });
  const only = Object.values(endpoints)[0];
  const derived = Object.entries(expose).flatMap(([name, build]) =>
    Object.hasOwn(endpoints, name) || !only ? [] : [[name, build(at(only.port))] as const],
  );
  return Object.fromEntries([...named, ...derived]);
}

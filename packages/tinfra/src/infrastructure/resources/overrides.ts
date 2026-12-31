import { TinfraError } from '../../runtime/errors';
import type { Address, ContainerOptions, Ready } from '../../runtime/resources/providers';

/**
 * What the `container` option of a container resource can change; what the user passes wins over
 * the defaults of the technology.
 *
 * @remarks Only `ready.timeoutMs` of the readiness can be changed: the probe itself belongs to the
 * technology. There is no `network`: a fixed probe on the host network could answer for a server of
 * the host.
 */
export interface ContainerOverrides extends Pick<
  ContainerOptions,
  'pull' | 'env' | 'command' | 'mounts' | 'capAdd' | 'capDrop' | 'stopTimeoutMs'
> {
  /** Image to run instead of the default one. */
  readonly image?: string;
  /** Port the server listens on inside the image, when it is not the default one. */
  readonly port?: number;
  /**
   * Host port to publish `port` on. By default a free one is chosen, which is what lets sessions
   * run in parallel; a fixed port collides when two sessions start at once.
   */
  readonly hostPort?: number;
  /** Longer or shorter wait for the server to become ready. */
  readonly ready?: { readonly timeoutMs?: number };
}

/** What a technology contributes to its container: environment, command, readiness and outputs. */
export interface ContainerBuild<Extra extends string> {
  readonly env?: Readonly<Record<string, string>>;
  readonly command?: readonly string[];
  /** The command carries what the outputs promise, such as a password: it cannot be replaced. */
  readonly commandRequired?: true;
  /** Command run on the host with DATABASE_URL (and its parts) before schema introspection. */
  readonly migrate?: readonly string[];
  /** Also run `migrate` once the server is ready, for a service that uses it as it is. */
  readonly migrateOnStart?: true;
  /** Mandatory: a resource is never handed to a test before it answers. */
  readonly ready: Ready;
  /** One function per derived output, from the published address. */
  readonly expose: Readonly<Record<Extra, (address: Address) => string>>;
}

/**
 * The outputs every specialized resource derives from its published address, next to its own; a
 * technology cannot declare them.
 */
export const derived = {
  host: (address: Address) => address.host,
  port: (address: Address) => String(address.port),
  address: (address: Address) => `${address.host}:${address.port}`,
};

const accepted = [
  'image',
  'pull',
  'port',
  'hostPort',
  'env',
  'command',
  'mounts',
  'capAdd',
  'capDrop',
  'stopTimeoutMs',
  'ready',
];
// Container settings that are not options of a technology: ignoring one would run something else.
const misplaced = [...accepted, 'binds', 'volumes', 'network', 'build'];

function reject(name: string, why: string): never {
  throw new TinfraError('invalid_options', `${name}(): ${why}`);
}

/** Refuses container settings next to the options of the technology. Names keys, never values. */
export function checkPlacement(name: string, options: object): void {
  const keys = misplaced.filter((key) => Object.hasOwn(options, key));
  if (keys.length > 0) reject(name, `move ${keys.join(', ')} into "container"`);
}

/** The keys of the `container` option that cannot be honoured. */
function unsupported({ ready, ...over }: ContainerOverrides): string[] {
  return [
    ...Object.keys(over).filter((key) => !accepted.includes(key)),
    ...Object.keys(ready ?? {})
      .filter((key) => key !== 'timeoutMs')
      .map((key) => `ready.${key}`),
  ];
}

/**
 * Refuses a `container` option that would be dropped or would contradict what the technology
 * derives its outputs and probe from. Names keys, never values.
 *
 * @param technology - Its name and the environment names it owns even when it does not set them.
 * @param over - The `container` option of the user.
 * @param own - What the technology built.
 */
export function checkOverrides(
  technology: { readonly name: string; readonly protectedEnv?: readonly string[] },
  over: ContainerOverrides,
  own: ContainerBuild<string>,
): void {
  const { name, protectedEnv = [] } = technology;
  const unknown = unsupported(over);
  if (unknown.length > 0) reject(name, `unsupported in "container": ${unknown.join(', ')}`);
  const clashes = Object.entries(over.env ?? {})
    .filter(([key, value]) =>
      own.env && Object.hasOwn(own.env, key) ? value !== own.env[key] : protectedEnv.includes(key),
    )
    .map(([key]) => key);
  if (clashes.length > 0)
    reject(name, `container.env cannot set ${clashes.join(', ')}: the options of ${name} own them`);
  if (own.commandRequired && over.command !== undefined)
    reject(name, 'container.command would drop settings the outputs depend on; use its options');
}

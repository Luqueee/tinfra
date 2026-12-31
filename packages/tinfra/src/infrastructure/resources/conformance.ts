import { isDeepStrictEqual } from 'node:util';
import { TinfraError } from '../../runtime/errors';
import { checkLeaf, checkTree, container } from '../../runtime/resources/providers';
import type { Address, ReadyLeaf } from '../../runtime/resources/providers';
import { compose } from './define';
import type { ContainerBuild, ContainerResourceSpec } from './define';
import { derived } from './overrides';

const sample: Address = { host: '127.0.0.1', port: 49200 };
/** A port no technology uses by default, to see that the probe follows the one it is given. */
const moved = 12_345;
const pinned = /^(?:[^\s@]+:(?!latest$)[^\s:/@]+|[^\s@]+@sha256:[0-9a-f]{64})$/;
/** The settings of a `container` option that reach the container as they are. */
const sandbox = {
  mounts: [{ type: 'volume' as const, target: '/probe' }],
  capAdd: ['CHOWN'],
  capDrop: ['ALL'],
  stopTimeoutMs: 1000,
};

/** What a build means, comparable: functions are replaced by what they return for a sample address. */
function shape(build: ContainerBuild<string>): unknown {
  const { expose, ...rest } = build;
  return { ...rest, expose: Object.entries(expose).map(([k, fn]) => [k, fn(sample)]) };
}

function identity(spec: ContainerResourceSpec<never, string>): string[] {
  const out: string[] = [];
  if (!/^[a-z][a-z0-9-]*$/.test(spec.name))
    out.push('name must be lowercase letters, digits and dashes');
  if (!pinned.test(spec.defaultImage))
    out.push(`defaultImage "${spec.defaultImage}" needs a pinned tag, never latest`);
  if (!Number.isInteger(spec.defaultPort) || spec.defaultPort < 1 || spec.defaultPort > 65_535)
    out.push('defaultPort must be an integer between 1 and 65535');
  if (!/^[a-z][a-z0-9+.-]*$/.test(spec.protocol))
    out.push('protocol must be a lowercase URL scheme, such as postgres');
  return out;
}

function outputs(build: ContainerBuild<string>): string[] {
  const out: string[] = [];
  for (const [name, value] of Object.entries(build.expose)) {
    if (Object.hasOwn(derived, name)) out.push(`output "${name}" is reserved`);
    const text: unknown = value(sample);
    if (typeof text !== 'string' || text === '')
      out.push(`output "${name}" must be a non-empty string`);
  }
  return out;
}

function overrides(
  spec: ContainerResourceSpec<never, string>,
  build: ContainerBuild<string>,
): string[] {
  const command = build.commandRequired ? {} : { command: ['probe'] };
  const merged = compose(
    spec,
    {
      ...sandbox,
      ...command,
      image: 'probe:1',
      pull: 'never',
      port: moved,
      hostPort: 40_000,
      env: { TINFRA_PROBE: '1' },
      ready: { timeoutMs: 1234 },
    },
    build,
  );
  const listener = merged.endpoints?.url;
  const honoured: readonly (readonly [string, boolean])[] = [
    ['image replaces the default', merged.image === 'probe:1'],
    ['pull is passed on', merged.pull === 'never'],
    ['port replaces the default', listener?.port === moved],
    ['hostPort is passed on', listener?.hostPort === 40_000],
    ['env is merged over the technology env', merged.env?.TINFRA_PROBE === '1'],
    [
      'command replaces the default',
      isDeepStrictEqual(merged.command, command.command ?? build.command),
    ],
    [
      'mounts, capabilities and stop time are passed on',
      Object.entries(sandbox).every(([key, value]) =>
        isDeepStrictEqual(Reflect.get(merged, key), value),
      ),
    ],
    [
      'the readiness probe stays the technology one, with the user timeout',
      isDeepStrictEqual(merged.ready, { ...build.ready, timeoutMs: 1234 }),
    ],
  ];
  return honoured
    .filter(([, ok]) => !ok)
    .map(([rule]) => `the user override must be honoured: ${rule}`);
}

function readiness({ ready }: ContainerBuild<string>): string[] {
  if (!ready) return ['ready must declare a readiness probe'];
  try {
    checkTree<ReadyLeaf>(ready, checkLeaf);
    return [];
  } catch (error) {
    if (error instanceof TinfraError) return [error.message];
    throw error;
  }
}

/** The checks that depend on the kind of driver a spec offers. */
function drivers<Options, const Extra extends string>(
  spec: ContainerResourceSpec<Options, Extra>,
  first: ContainerBuild<Extra>,
): string[] {
  const out: string[] = [];
  if (spec.relationalDriver && spec.keyValueDriver)
    out.push('A spec offers either relationalDriver or keyValueDriver, not both');
  const migrate = first.migrate;
  // Read loosely: a specification in JavaScript may declare anything.
  const command: unknown = Reflect.get(Object(migrate), 'command') ?? migrate;
  if (
    migrate !== undefined &&
    (!Array.isArray(command) || command.length === 0 || command.some((p) => typeof p !== 'string'))
  )
    out.push('build().migrate must be a non-empty array of strings, or { command, history }');
  return out;
}

/**
 * The rules every container resource must follow, as a list of violations (empty when it conforms).
 *
 * Checks that the name, protocol and default image are well formed (the image tag pinned, never
 * `latest`), that `build` is pure and works without options, that readiness is declared with a
 * non-empty command when it is `exec`, that the `expose` functions return text under free names,
 * and that every setting of {@link ContainerOverrides} is honoured with one merge rule. It starts
 * nothing and needs no Docker.
 *
 * @param spec - The technology under test, usually the `spec` of a resource factory.
 * @returns One message per violated rule.
 * @example
 * ```ts
 * expect(checkResourceSpec(redis.spec)).toEqual([]);
 * ```
 */
export function checkResourceSpec<Options, const Extra extends string>(
  spec: ContainerResourceSpec<Options, Extra>,
): readonly string[] {
  const out = identity(spec);
  const build = (port: number) => spec.build(undefined, port);
  const first = build(spec.defaultPort);
  if (!isDeepStrictEqual(shape(first), shape(build(spec.defaultPort))))
    out.push('build() must be pure and deterministic');
  out.push(...readiness(first), ...drivers(spec, first), ...outputs(first));
  try {
    out.push(...overrides(spec, first));
    container(compose(spec, {}, first));
  } catch (error) {
    out.push(
      `the resource cannot be described: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return out;
}

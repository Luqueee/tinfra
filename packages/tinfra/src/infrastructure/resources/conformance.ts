import { isDeepStrictEqual } from 'node:util';
import { container } from '../../runtime/resources/providers';
import type { Address } from '../../runtime/resources/providers';
import { compose } from './define';
import type { ContainerBuild, ContainerResourceSpec } from './define';

const sample: Address = { host: '127.0.0.1', port: 49200 };
const pinned = /^(?:[^\s@]+:(?!latest$)[^\s:/@]+|[^\s@]+@sha256:[0-9a-f]{64})$/;
const reserved = ['host', 'port', 'address'];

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
  return out;
}

function outputs(
  spec: ContainerResourceSpec<never, string>,
  build: ContainerBuild<string>,
): string[] {
  const out: string[] = [];
  const keys = Object.keys(build.expose).toSorted();
  if (!isDeepStrictEqual(keys, [...spec.outputs].toSorted()))
    out.push(`outputs [${spec.outputs.join(', ')}] must match expose [${keys.join(', ')}]`);
  for (const name of keys) {
    if (reserved.includes(name)) out.push(`output "${name}" is reserved`);
    const value: unknown = build.expose[name]?.(sample);
    if (typeof value !== 'string' || value === '')
      out.push(`output "${name}" must be a non-empty string`);
  }
  return out;
}

function overrides(
  spec: ContainerResourceSpec<never, string>,
  build: ContainerBuild<string>,
): string[] {
  const probe = {
    image: 'probe:1',
    pull: 'never' as const,
    port: 1234,
    hostPort: 40_000,
    env: { TINFRA_PROBE: '1' },
    command: ['probe'],
    ready: { timeoutMs: 1234 },
  };
  const merged = compose(spec, probe, build);
  const honoured: readonly (readonly [string, boolean])[] = [
    ['image replaces the default', merged.image === 'probe:1'],
    ['pull is passed on', merged.pull === 'never'],
    ['port replaces the default', merged.port === 1234],
    ['hostPort is passed on', merged.hostPort === 40_000],
    ['env is merged over the technology env', merged.env?.TINFRA_PROBE === '1'],
    ['command replaces the default', isDeepStrictEqual(merged.command, ['probe'])],
    ['ready.timeoutMs replaces the default', merged.ready?.timeoutMs === 1234],
    [
      'the readiness probe stays the technology one',
      isDeepStrictEqual(merged.ready, { ...build.ready, timeoutMs: 1234 }),
    ],
  ];
  return honoured
    .filter(([, ok]) => !ok)
    .map(([rule]) => `the user override must be honoured: ${rule}`);
}

function readiness(build: ContainerBuild<string>): string[] {
  if (!build.ready || !['tcp', 'exec', 'http'].includes(build.ready.type))
    return ['ready must declare a readiness probe'];
  if (build.ready.type === 'exec' && build.ready.command.length === 0)
    return ['ready.command must not be empty'];
  return [];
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
  if (
    spec.relationalDriver &&
    migrate !== undefined &&
    (!Array.isArray(migrate) || migrate.length === 0 || migrate.some((p) => typeof p !== 'string'))
  )
    out.push('build().migrate must be a non-empty array of strings');
  return out;
}

/**
 * The rules every container resource must follow, as a list of violations (empty when it conforms).
 *
 * Checks that the name and default image are well formed (the image tag pinned, never `latest`), that
 * `build` is pure and works without options, that readiness is declared, that the outputs match the
 * `expose` functions and return text, and that every override of {@link ContainerOverrides} is honoured
 * with one merge rule. It starts nothing and needs no Docker.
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
  const first = spec.build();
  if (!isDeepStrictEqual(shape(first), shape(spec.build())))
    out.push('build() must be pure and deterministic');
  out.push(...readiness(first));
  out.push(...drivers(spec, first));
  out.push(...outputs(spec, first), ...overrides(spec, first));
  try {
    container(compose(spec, {}, first));
  } catch (error) {
    out.push(
      `the resource cannot be described: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return out;
}

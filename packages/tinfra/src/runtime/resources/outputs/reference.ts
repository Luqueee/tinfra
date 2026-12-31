import type { Dependency, Environment, Handle, Input, Ref, Resource, Template } from '../model';

/**
 * Creates a typed stand-in for the resource that is, or will be, bound under `binding`.
 *
 * @typeParam O - The outputs the bound resource exposes; checked by {@link ref}.
 * @param binding - The key in the environment.
 * @returns A handle to pass to {@link ref}. It carries no runtime state.
 * @example
 * ```ts
 * const db = handle<{ url: string }>('db');
 * service({ command: ['./api'], env: { DATABASE_URL: ref(db, 'url') }, ready: { type: 'http', path: '/health' } });
 * ```
 */
export function handle<O extends Record<string, string>>(binding: string): Handle<O> {
  return { type: 'tinfra.handle', binding };
}

/**
 * Makes a resource depend on an output of another one.
 *
 * Pass the resource itself to point at that exact object, or a {@link handle} to point at whatever
 * is bound under that name when the environment is planned.
 *
 * @param target - The resource, or a handle to it.
 * @param output - An output name the resource declares; a misspelled name does not compile.
 * @returns A reference to use as an input (`env` value) of another resource. Its value is
 * resolved only after the target is ready, and the target is started first.
 * @example
 * ```ts
 * const db = postgres();
 * const api = service({ command: ['./api'], env: { DATABASE_URL: ref(db, 'url') }, ready: { type: 'http', path: '/' } });
 * ```
 */
export function ref<O extends Record<string, string>, C, K extends keyof NoInfer<O> & string>(
  target: Resource<O, C> | Handle<O>,
  output: K,
): Ref<K> {
  if ('binding' in target) return { type: 'tinfra.ref', binding: target.binding, output };
  return { type: 'tinfra.ref', resource: target, output };
}

/** The environment key a reference points at, if the environment contains it. */
export function refTarget(
  input: Ref,
  ids: ReadonlyMap<object, string>,
  environment: Environment,
): string | undefined {
  if ('binding' in input)
    return Object.hasOwn(environment, input.binding) ? input.binding : undefined;
  return ids.get(input.resource);
}

/**
 * Builds a string that embeds references, for values that are more than one output
 * (`redis://:${password}@${host}`). Interpolate {@link ref}s or plain strings.
 *
 * @returns A {@link Template} to use as an `env` value; every referenced resource starts first.
 * @example
 * ```ts
 * service({ command: ['./api'], env: { REDIS_URL: template`redis://${ref(cache, 'host')}:${ref(cache, 'port')}` }, ready: { type: 'started' } });
 * ```
 */
export function template(
  strings: TemplateStringsArray,
  ...values: readonly (string | Ref)[]
): Template {
  const parts: (string | Ref)[] = [];
  strings.forEach((text, index) => {
    if (text !== '') parts.push(text);
    const value = values[index];
    if (value !== undefined) parts.push(value);
  });
  return { type: 'tinfra.template', parts };
}

/** The references an input depends on, in order; none for a literal. */
export function refsOf(input: Input): readonly Ref[] {
  if (typeof input === 'string') return [];
  if (input.type === 'tinfra.template')
    return input.parts.filter((part): part is Ref => typeof part !== 'string');
  return [input];
}

/** Replaces every reference of an input; `resolveRef` maps each one to its value. */
export function mapRefs(input: Input, resolveRef: (ref: Ref) => string): string;
export function mapRefs(input: Input, resolveRef: (ref: Ref) => Ref): Input;
export function mapRefs(input: Input, resolveRef: (ref: Ref) => string | Ref): Input {
  if (typeof input === 'string') return input;
  if (input.type === 'tinfra.template') {
    const parts = input.parts.map((part) => (typeof part === 'string' ? part : resolveRef(part)));
    return parts.every((part) => typeof part === 'string')
      ? parts.join('')
      : { type: 'tinfra.template', parts };
  }
  return resolveRef(input);
}

/** The environment key a `dependsOn` entry points at, if the environment contains it. */
export function dependencyTarget(
  dependency: Dependency,
  ids: ReadonlyMap<object, string>,
  environment: Environment,
): string | undefined {
  if ('type' in dependency && dependency.type === 'tinfra.handle')
    return Object.hasOwn(environment, dependency.binding) ? dependency.binding : undefined;
  return ids.get(dependency);
}

/** The `dependsOn` entries of a resource, with resource objects replaced by the binding they have in `replaced`. */
export function repointDependencies(
  dependencies: readonly Dependency[],
  replaced: ReadonlyMap<object, string>,
): readonly Dependency[] {
  return dependencies.map((dependency) => {
    if ('type' in dependency && dependency.type === 'tinfra.handle') return dependency;
    const binding = replaced.get(dependency);
    return binding === undefined ? dependency : handle(binding);
  });
}

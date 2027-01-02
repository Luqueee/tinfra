import { resolve } from 'node:path';
import { TinfraError } from '../../../errors';
import { handle, mapRefs, repointDependencies, withDeclared } from '../../../resources';
import type {
  Declared,
  Environment,
  GeneratorCapability,
  Handle,
  Input,
  Ref,
  Resource,
} from '../../../resources';
import { clientRefusal } from '../../clients';
import { declarationOf } from './settings';
import type { SourceBinding, WebBindingMetadata } from '../../types';
import type { ResourceEntry, State } from './entries';
import { ownSettings } from './settings';
import type { OwnSettings } from './settings';

export function repoint(
  inputs: Resource['inputs'],
  replaced: ReadonlyMap<object, string>,
): Resource['inputs'] {
  const result: Record<string, Input> = {};
  for (const [key, value] of Object.entries(inputs))
    result[key] = mapRefs(value, (reference): Ref => {
      if (!('resource' in reference)) return reference;
      const binding = replaced.get(reference.resource);
      return binding === undefined
        ? reference
        : { type: 'tinfra.ref', binding, output: reference.output };
    });
  return result;
}

export function isResource(value: unknown): value is Resource {
  return (
    typeof value === 'object' &&
    value !== null &&
    'provider' in value &&
    'inputs' in value &&
    'kind' in value
  );
}
function fixedPort(port: unknown): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port > 0 && port <= 65_535;
}

function commandArgs(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const args = value.filter((part): part is string => typeof part === 'string');
  if (
    args.length === 0 ||
    args.length !== value.length ||
    args[0] === '' ||
    args.some((part) => part.includes('{port}'))
  )
    return undefined;
  return args;
}

function literalInputs(inputs: Resource['inputs']): boolean {
  return Object.values(inputs).every(
    (value) => typeof value === 'string' && !value.includes('{port}'),
  );
}

function containsProtected(inputs: Resource['inputs'], text: string): boolean {
  let decoded = text;
  for (;;) {
    if (
      Object.values(inputs).some(
        (value) => typeof value === 'string' && value !== '' && decoded.includes(value),
      )
    )
      return true;
    const next = decoded.replace(/(?:%[0-9a-f]{2})+/gi, (part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part.replace(/%([0-9a-f]{2})/gi, (_, hex: string) =>
          String.fromCharCode(Number.parseInt(hex, 16)),
        );
      }
    });
    if (next === decoded) break;
    decoded = next;
  }
  return false;
}

function httpReadiness(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Reflect.get(value, 'type') === 'http';
}

function isWebDriver(value: unknown): value is WebBindingMetadata['driver'] {
  return value === 'playwright' || value === 'puppeteer';
}

// Only a declared number: a referenced port is an input, and `literalInputs` rejects those.
function declaredPort(config: object): unknown {
  const listen: unknown = Reflect.get(config, 'listen');
  return typeof listen === 'object' && listen !== null ? Reflect.get(listen, 'port') : undefined;
}

function webServiceMetadata(resource: Resource, driver: unknown): WebBindingMetadata | undefined {
  const config = resource.config;
  if (typeof config !== 'object' || config === null) return undefined;
  const command = commandArgs(Reflect.get(config, 'command'));
  const cwd: unknown = Reflect.get(config, 'cwd');
  const port = declaredPort(config);
  if (
    command === undefined ||
    typeof cwd !== 'string' ||
    !fixedPort(port) ||
    !httpReadiness(Reflect.get(config, 'ready')) ||
    !literalInputs(resource.inputs) ||
    !isWebDriver(driver)
  )
    return undefined;
  const protectedText = (text: string) => containsProtected(resource.inputs, text);
  return {
    command: command.map((part) => (protectedText(part) ? '[protected]' : part)),
    cwd: resolve(cwd),
    port,
    driver,
    containsProtected: protectedText,
  };
}

export function webBinding(state: State, name: string): WebBindingMetadata | undefined {
  const entry = state.entries.get(name);
  if (entry?.kind !== 'resource' || entry.source?.kind !== 'web') return undefined;
  const resource = entry.directResource;
  if (resource?.kind !== 'process') return undefined;
  return webServiceMetadata(resource, entry.source.driver);
}
export function sourceBindings(state: State): Readonly<Record<string, SourceBinding>> {
  const sources: Record<string, SourceBinding> = {};
  for (const [name, entry] of state.entries)
    if (entry.kind === 'resource' && entry.source !== undefined)
      sources[name] = {
        source: entry.source,
        ...(entry.openapi === undefined ? {} : { openapi: entry.openapi }),
        ...(entry.transform === undefined ? {} : { transform: entry.transform }),
      };
  return sources;
}
export function generationCapabilities(state: State): readonly GeneratorCapability[] {
  return [
    ...state.generators,
    ...[...state.entries.values()].flatMap((entry) =>
      entry.kind === 'resource' && entry.directResource?.generator
        ? [entry.directResource.generator]
        : [],
    ),
  ];
}

/** Why `entry` cannot bind the local resource `built`: each of these would change what it yields. */
function localRefusal(built: Resource, entry: ResourceEntry): string | undefined {
  if (built.provider.ownership === 'borrowed')
    return 'its view is made by this process, so it cannot be borrowed';
  if (entry.clients) return 'the test receives its view, so it takes no client options';
  if (entry.isolate) return 'a view cannot be copied: use `fresh`, not `isolate`';
  return undefined;
}

/** A local resource is made where it is used: one per test unless the binding says otherwise. */
function bindingSettings(name: string, built: Resource, entry: ResourceEntry): OwnSettings {
  const own = ownSettings(entry);
  if (!built.provider.local) return own;
  const refusal = localRefusal(built, entry);
  if (refusal) throw new TinfraError('invalid_binding', `Binding "${name}" is local: ${refusal}`);
  return { ...own, fresh: own.fresh ?? built.fresh ?? 'test' };
}

/** The built resource with what its binding adds; itself when that is nothing. */
function carried(built: Resource, own: OwnSettings, declared: Declared | undefined): Resource {
  if (Object.keys(own).length === 0 && !declared) return built;
  const resource = { ...built, ...own };
  return declared ? withDeclared(resource, declared) : resource;
}

/** Evaluates every resource definition, giving each the handles of the resources declared before it. */
export function environment(state: State): Environment {
  const handles: Record<string, Handle> = {};
  const result: Record<string, Resource> = {};
  const replaced = new Map<object, string>();
  let copied = false;
  for (const [name, entry] of state.entries) {
    if (entry.kind !== 'resource') continue;
    const built = entry.build({ ...handles });
    if (!isResource(built))
      throw new TinfraError(
        'invalid_binding',
        `Binding "${name}" is a resource but its factory returned something else; pass { scope } to bind a value`,
      );
    replaced.set(built, name);
    const own = bindingSettings(name, built, entry);
    const refusal = clientRefusal(built, entry.clients);
    if (refusal) throw new TinfraError('invalid_binding', `Binding "${name}", ${refusal}`);
    const resource = carried(built, own, declarationOf(state, name, entry));
    copied ||= resource !== built;
    result[name] = resource;
    handles[name] = handle(name);
  }
  if (copied) {
    for (const [name, resource] of Object.entries(result)) {
      result[name] = {
        ...resource,
        inputs: repoint(resource.inputs, replaced),
        ...(resource.dependsOn
          ? { dependsOn: repointDependencies(resource.dependsOn, replaced) }
          : {}),
      };
    }
  }
  return result;
}

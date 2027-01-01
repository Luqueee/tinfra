import { resolve } from 'node:path';
import { ref, tinfra } from 'tinfra';
import type { Ref, Resource, ResourceBinding, Tinfra } from 'tinfra';
import { handle } from 'tinfra/adapters';
import type { Capabilities, ContainerRuntime } from 'tinfra/adapters';
import { ProjectError } from 'tinfra/project';
import type { Binding, Environment, Manifest, ProjectReady, Value } from 'tinfra/project';
import { container, postgres, redis, service } from 'tinfra/resources';
import type { ServiceObserver } from 'tinfra/resources';

/** What the environment needs from the caller: where files are, where secrets are read, who watches services. */
export interface Context {
  readonly root: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  observe(name: string): ServiceObserver;
}

function value(item: Value, context: Context): string | Ref {
  if (typeof item === 'string') return item;
  if (item.kind === 'ref') return ref(handle(item.binding), item.output);
  return context.env[item.name] ?? '';
}

function values(record: Readonly<Record<string, Value>> | undefined, context: Context) {
  return Object.fromEntries(
    Object.entries(record ?? {}).map(([key, item]) => [key, value(item, context)]),
  );
}

function template(text: string): (found: { host: string; port: number }) => string {
  return (found) =>
    text.replaceAll(/\{(host|port|address)\}/g, (_, key: string) =>
      key === 'address'
        ? `${found.host}:${found.port}`
        : String(key === 'host' ? found.host : found.port),
    );
}

type Condition = Extract<ProjectReady, { readonly type: string }>;

/** A declaration whose conditions, also inside groups, are all of the types `Type`. */
type Only<Type extends Condition['type']> =
  | Extract<Condition, { readonly type: Type }>
  | {
      readonly all: readonly [Only<Type>, ...Only<Type>[]];
      readonly timeoutMs?: number;
      readonly any?: never;
    }
  | {
      readonly any: readonly [Only<Type>, ...Only<Type>[]];
      readonly timeoutMs?: number;
      readonly all?: never;
    };

function only<Type extends Condition['type']>(
  ready: ProjectReady,
  types: readonly Type[],
): ready is Only<Type> {
  if ('type' in ready) return types.some((type) => type === ready.type);
  const members: readonly ProjectReady[] = ready.all ?? ready.any ?? [];
  return members.every((member) => only(member, types));
}

function readiness<Type extends Condition['type']>(
  name: string,
  kind: 'service' | 'container',
  ready: ProjectReady,
  types: readonly Type[],
): Only<Type> {
  if (!only(ready, types))
    throw new ProjectError(
      'bad_ready',
      `${name}: a ${kind} cannot use this readiness check`,
      'Validate the manifest first',
    );
  return ready;
}

function serviceResource(
  binding: Extract<Binding, { kind: 'service' }>,
  context: Context,
): Resource {
  const ready = readiness(binding.name, 'service', binding.ready, ['http', 'tcp', 'started']);
  const base = {
    command: binding.command,
    cwd: resolve(context.root, binding.cwd ?? '.'),
    env: values(binding.env, context),
    observe: context.observe(binding.name),
  };
  // A worker that only has to stay alive takes no `listen`: validation refuses the pair.
  if ('type' in ready && ready.type === 'started') return service({ ...base, ready });
  const { listen } = binding;
  return service({ ...base, ...(listen === undefined ? {} : { listen }), ready });
}

function containerResource(
  binding: Extract<Binding, { kind: 'container' }>,
  context: Context,
): Resource {
  const { build, image } = binding;
  const ready =
    binding.ready === undefined
      ? undefined
      : readiness(binding.name, 'container', binding.ready, ['http', 'tcp', 'exec', 'imageHealth']);
  const common = {
    ...(binding.endpoints === undefined ? {} : { endpoints: binding.endpoints }),
    ...(binding.command === undefined ? {} : { command: binding.command }),
    ...(ready === undefined ? {} : { ready }),
    ...(binding.env === undefined ? {} : { env: values(binding.env, context) }),
    ...(binding.expose === undefined
      ? {}
      : {
          expose: Object.fromEntries(
            Object.entries(binding.expose).map(([key, text]) => [key, template(text)]),
          ),
        }),
  };
  if (build !== undefined)
    return container({
      ...common,
      build: { ...build, context: resolve(context.root, build.context) },
    });
  if (image === undefined)
    throw new ProjectError(
      'image_or_build',
      `${binding.name}: a container needs an image or a build`,
      'Validate the manifest first',
    );
  return container({ ...common, image });
}

function databaseResource(binding: Extract<Binding, { kind: 'database' }>): Resource {
  const image = binding.container?.image;
  const overrides = image === undefined ? {} : { container: { image } };
  if (binding.engine === 'redis') return redis(overrides);
  return postgres({
    ...overrides,
    ...(binding.database === undefined ? {} : { database: binding.database }),
  });
}

/** The runtime environment of a validated manifest: its bindings as resources, refs as references. */
export function environmentOf(manifest: Manifest, context: Context): Environment {
  return Object.fromEntries(
    manifest.bindings.map((binding): [string, Resource] => {
      if (binding.kind === 'service') return [binding.name, serviceResource(binding, context)];
      if (binding.kind === 'database') return [binding.name, databaseResource(binding)];
      return [binding.name, containerResource(binding, context)];
    }),
  );
}

/** Calls the caller's runtime, which may be a class: a copy would lose its methods. */
function pluginOf(runtime: ContainerRuntime) {
  return {
    capability: 'containers' as const,
    run: (...args: Parameters<ContainerRuntime['run']>) => runtime.run(...args),
    build: (...args: Parameters<ContainerRuntime['build']>) => runtime.build(...args),
    list: (key: string) => runtime.list(key),
    listByLabel: (label: Parameters<ContainerRuntime['listByLabel']>[0]) =>
      runtime.listByLabel(label),
    removeAll: (...args: Parameters<ContainerRuntime['removeAll']>) => runtime.removeAll(...args),
  };
}

type Named = Readonly<Record<string, ResourceBinding<Record<string, string>>>>;

/** A project with every resource of `environment` under its name. */
export function projectOf(environment: Environment, { containers }: Capabilities): Tinfra<Named> {
  const root = containers ? tinfra.use(pluginOf(containers)) : tinfra;
  return Object.entries(environment).reduce<Tinfra<Named>>(
    (project, [name, resource]) => project.bind(name, resource),
    root,
  );
}

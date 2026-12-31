import { resolve } from 'node:path';
import { ref } from 'tinfra';
import type { Ref, Resource } from 'tinfra';
import { handle } from 'tinfra/adapters';
import { ProjectError } from 'tinfra/project';
import type { Binding, Environment, Manifest, Value } from 'tinfra/project';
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

function serviceResource(
  binding: Extract<Binding, { kind: 'service' }>,
  context: Context,
): Resource {
  const { ready } = binding;
  if (ready.type === 'exec')
    throw new ProjectError(
      'bad_ready',
      `${binding.name}: a service cannot use an exec check`,
      'Validate the manifest first',
    );
  const base = {
    command: binding.command,
    cwd: resolve(context.root, binding.cwd ?? '.'),
    ...(binding.listen === undefined ? {} : { listen: binding.listen }),
    env: values(binding.env, context),
    observe: context.observe(binding.name),
  };
  return ready.type === 'started' ? service({ ...base, ready }) : service({ ...base, ready });
}

function containerResource(
  binding: Extract<Binding, { kind: 'container' }>,
  context: Context,
): Resource {
  const { ready, build, image } = binding;
  if (ready?.type === 'started')
    throw new ProjectError(
      'bad_ready',
      `${binding.name}: a container cannot use a started check`,
      'Validate the manifest first',
    );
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

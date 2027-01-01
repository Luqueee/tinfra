import { normalizePath } from '../check';
import type { Binding, Ready, Value } from '../manifest';
import { block, identifier, key, quote, sorted, strings, template } from './source';

/** What the rendered text needs imported or defined, as `module:name` tokens. */
export interface Rendered {
  readonly text: string;
  readonly needs: readonly string[];
}

interface Context {
  readonly needs: Set<string>;
  readonly depth: number;
}

function location(path: string, context: Context): string {
  context.needs.add('url:fileURLToPath');
  const relative = normalizePath(path).replace(/^\.\//, '');
  return `fileURLToPath(new URL(${quote(relative === '.' ? '.' : `./${relative}`)}, import.meta.url))`;
}

function value(item: Value, context: Context): string {
  if (typeof item === 'string') return quote(item);
  if (item.kind === 'secret') {
    context.needs.add('helper:required');
    return `required(${quote(item.name)})`;
  }
  context.needs.add('tinfra:ref');
  return `ref(${identifier(item.binding)}, ${quote(item.output)})`;
}

type Pair = readonly [string, string] | undefined;

function pairs(...items: Pair[]): [string, string][] {
  return items.flatMap((item) =>
    item === undefined ? [] : [[item[0], item[1]] as [string, string]],
  );
}

function env(record: Readonly<Record<string, Value>> | undefined, context: Context): Pair {
  if (record === undefined) return undefined;
  const rendered = Object.fromEntries(
    Object.entries(record).map(([name, item]) => [name, value(item, context)]),
  );
  return ['env', block(sorted(rendered), context.depth + 1)];
}

function inline(parts: readonly (string | undefined)[]): string {
  return `{ ${parts.filter((part) => part !== undefined).join(', ')} }`;
}

function time(name: 'timeoutMs' | 'settleMs', ms: number | undefined): string | undefined {
  return ms === undefined ? undefined : `${name}: ${ms}`;
}

function condition(item: Extract<Ready, { readonly type: string }>): string {
  return inline([
    `type: ${quote(item.type)}`,
    item.type === 'http' ? `path: ${quote(item.path)}` : undefined,
    item.type === 'http' && item.status !== undefined ? `status: ${item.status}` : undefined,
    item.type === 'exec' ? `command: ${strings(item.command)}` : undefined,
    (item.type === 'tcp' || item.type === 'http') && item.endpoint !== undefined
      ? `endpoint: ${quote(item.endpoint)}`
      : undefined,
    item.type === 'started' ? time('settleMs', item.settleMs) : time('timeoutMs', item.timeoutMs),
  ]);
}

function tree(item: Ready): string {
  if ('type' in item) return condition(item);
  const name = item.all === undefined ? 'any' : 'all';
  const members: readonly Ready[] = item.all ?? item.any ?? [];
  return inline([`${name}: [${members.map(tree).join(', ')}]`, time('timeoutMs', item.timeoutMs)]);
}

function ready(item: Ready | undefined): Pair {
  return item === undefined ? undefined : ['ready', tree(item)];
}

type Service = Extract<Binding, { kind: 'service' }>;
type Container = Extract<Binding, { kind: 'container' }>;

function listen(item: Service['listen']): Pair {
  if (item === undefined) return undefined;
  const variable = item.env === undefined ? undefined : `env: ${quote(item.env)}`;
  const port = item.port === undefined ? undefined : `port: ${item.port}`;
  return ['listen', inline([variable, port])];
}

function endpoints(record: Container['endpoints'], context: Context): Pair {
  if (record === undefined) return undefined;
  const rendered = Object.fromEntries(
    Object.entries(record).map(([name, { protocol, port, hostPort }]) => [
      name,
      inline([
        `protocol: ${quote(protocol)}`,
        `port: ${port}`,
        hostPort === undefined ? undefined : `hostPort: ${hostPort}`,
      ]),
    ]),
  );
  return ['endpoints', block(sorted(rendered), context.depth + 1)];
}

function expose(record: Readonly<Record<string, string>> | undefined, context: Context): Pair {
  if (record === undefined) return undefined;
  const entries = sorted(record).map(([name, text]): [string, string] => {
    const { code, used } = template(text);
    return [name, `({ ${used.join(', ')} }) => ${code}`];
  });
  return ['expose', block(entries, context.depth + 1)];
}

function optional(
  name: string,
  text: string | undefined,
  render: (text: string) => string = quote,
): Pair {
  return text === undefined ? undefined : [name, render(text)];
}

type Build = NonNullable<Container['build']>;

function buildBlock(build: Build, context: Context): string {
  const inner = { ...context, depth: context.depth + 1 };
  const args =
    build.args === undefined
      ? undefined
      : block(
          sorted(
            Object.fromEntries(
              Object.entries(build.args).map(([name, text]) => [name, quote(text)]),
            ),
          ),
          inner.depth + 1,
        );
  return block(
    pairs(
      ['context', location(build.context, inner)],
      optional('dockerfile', build.dockerfile, (text) => quote(normalizePath(text))),
      optional('target', build.target),
      args === undefined ? undefined : ['args', args],
    ),
    context.depth + 1,
  );
}

function resource(binding: Binding, context: Context): string {
  const { needs, depth } = context;
  if (binding.kind === 'service') {
    needs.add('resources:service');
    const cwd = binding.cwd;
    return `service(${block(
      pairs(
        ['command', strings(binding.command)],
        cwd === undefined ? undefined : ['cwd', location(cwd, context)],
        listen(binding.listen),
        // `web.bind` opens the endpoint that the resource declares.
        binding.webClient ? ['endpoints', "{ url: { protocol: 'http' } }"] : undefined,
        env(binding.env, context),
        ready(binding.ready),
      ),
      depth,
    )})`;
  }
  if (binding.kind === 'database') {
    needs.add(`resources:${binding.engine}`);
    const options = pairs(
      optional('container', binding.container?.image, (image) => `{ image: ${quote(image)} }`),
      optional('database', binding.database),
    );
    return `${binding.engine}(${options.length ? block(options, depth) : ''})`;
  }
  needs.add('resources:container');
  const build = binding.build;
  return `container(${block(
    pairs(
      optional('image', binding.image),
      build === undefined ? undefined : ['build', buildBlock(build, context)],
      endpoints(binding.endpoints, context),
      binding.command === undefined ? undefined : ['command', strings(binding.command)],
      env(binding.env, context),
      ready(binding.ready),
      expose(binding.expose, context),
    ),
    depth,
  )})`;
}

function destructure(names: readonly string[]): string {
  const parts = names.map((name) =>
    identifier(name) === name ? name : `${key(name)}: ${identifier(name)}`,
  );
  return `({ ${parts.join(', ')} })`;
}

function bindingOptions(binding: Binding, needs: Set<string>): string | undefined {
  if (binding.kind === 'service' && binding.webClient) {
    needs.add('protocols:web');
    needs.add(`engines:${binding.webClient.driver}`);
    return `{
      source: { kind: 'web', driver: ${quote(binding.webClient.driver)} },
      client: web.bind(${binding.webClient.driver}()),
    }`;
  }
  return binding.kind === 'database' && binding.isolate !== undefined
    ? `{ isolate: ${quote(binding.isolate)} }`
    : undefined;
}

/**
 * One `.bind(...)` of the chain for a binding. A binding that refers to others is written as a
 * factory over their handles, so a wrong name or output is a type error in the configuration.
 */
export function renderBinding(binding: Binding, dependencies: readonly string[]): Rendered {
  const needs = new Set<string>();
  const factory = dependencies.length > 0;
  const body = resource(binding, { needs, depth: factory ? 3 : 2 });
  const options = bindingOptions(binding, needs);
  const lines = [
    '  .bind(',
    `    ${quote(binding.name)},`,
    ...(factory ? [`    ${destructure(dependencies)} =>`, `      ${body},`] : [`    ${body},`]),
    ...(options === undefined ? [] : [`    ${options},`]),
    '  )',
  ];
  return { text: lines.join('\n'), needs: [...needs] };
}

import { dependenciesOf, dependencyOrder } from '../check';
import type { Manifest } from '../manifest';
import { renderBinding } from './binding';

const requiredHelper = `const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined) throw new Error(\`Set \${name} to run the tests\`);
  return value;
};`;

/** The modules the rendered code imports from, with the names it takes from each. */
export type Imports = ReadonlyMap<string, readonly string[]>;

/** What a manifest renders to, before it is placed in a file. */
export interface Pieces {
  readonly imports: Imports;
  /** The `required` helper that reads a secret from the environment, when one is used. */
  readonly helper: string | undefined;
  /** `.use(docker())` when a container is involved, else nothing. */
  readonly use: string | undefined;
  readonly binds: readonly { readonly name: string; readonly text: string }[];
}

const modules: Readonly<Record<string, string>> = {
  url: 'node:url',
  tinfra: 'tinfra',
  engines: 'tinfra/engines',
  resources: 'tinfra/resources',
  protocols: 'tinfra/protocols',
};

function importsOf(needs: ReadonlySet<string>): Imports {
  const found = new Map<string, Set<string>>();
  for (const need of needs) {
    const [group = '', name = ''] = need.split(':');
    const module = modules[group];
    if (module !== undefined) found.set(module, (found.get(module) ?? new Set()).add(name));
  }
  return new Map([...found].map(([module, names]) => [module, [...names].toSorted()]));
}

/**
 * Renders the bindings of a manifest in dependency order, leaving out the names in `skip` (the ones
 * a file already binds). The manifest must be valid.
 */
export function pieces(manifest: Manifest, skip: ReadonlySet<string> = new Set()): Pieces {
  const ordering = dependencyOrder(manifest);
  const order = ordering.ok ? ordering.order : [];
  const needs = new Set<string>(['tinfra:tinfra']);
  const binds: { name: string; text: string }[] = [];
  for (const name of order) {
    const binding = manifest.bindings.find((item) => item.name === name);
    if (binding === undefined || skip.has(name)) continue;
    const rendered = renderBinding(binding, dependenciesOf(binding));
    rendered.needs.forEach((need) => needs.add(need));
    binds.push({ name, text: rendered.text });
  }
  const docker =
    binds.length > 0 &&
    manifest.bindings.some((item) => item.kind !== 'service' && !skip.has(item.name));
  if (docker) needs.add('engines:docker');
  const used = needs.has('helper:required');
  return {
    imports: importsOf(needs),
    helper: used ? requiredHelper : undefined,
    use: docker ? '  .use(docker())' : undefined,
    binds,
  };
}

/** `import { a, b } from 'module';` lines, modules in a fixed order. */
export function importLines(imports: Imports): string[] {
  const order = ['node:url', 'tinfra', 'tinfra/engines', 'tinfra/protocols', 'tinfra/resources'];
  return order.flatMap((module) => {
    const names = imports.get(module);
    return names?.length ? [`import { ${names.join(', ')} } from '${module}';`] : [];
  });
}

/** A whole `tinfra.config.ts`. */
export function renderFile(manifest: Manifest): string {
  const parts = pieces(manifest);
  const chain = [...(parts.use ? [parts.use] : []), ...parts.binds.map((bind) => bind.text)];
  return [
    importLines(parts.imports).join('\n'),
    ...(parts.helper ? [parts.helper] : []),
    `export default tinfra\n${chain.join('\n')};`,
    '',
  ].join('\n\n');
}

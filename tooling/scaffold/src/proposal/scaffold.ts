import { writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

const pathExists = (target: string): Promise<boolean> =>
  Bun.file(target)
    .stat()
    .then(
      () => true,
      () => false,
    );

export type ScaffoldKind = 'package' | 'adapter' | 'feature';
export type ScaffoldRequest = {
  readonly kind: ScaffoldKind;
  readonly name: string;
  readonly packageName?: string;
  readonly profile?: string;
  readonly moduleName?: string;
  readonly packageEntry?: string;
  readonly entry?: string;
  readonly implementation?: string;
  readonly test?: string;
};
export type ScaffoldPlan = {
  readonly boundary: object;
  readonly files: Readonly<Record<string, string>>;
};

type Registry = { readonly packages: readonly { readonly name: string; readonly path: string }[] };

const validName = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const genericName =
  /^(?:utils|helpers|misc|common|stuff|shared-utils|manager|(?:part|chunk)-[0-9]+|[0-9]+)$/;

function isRegistry(value: unknown): value is Registry {
  if (typeof value !== 'object' || value === null || !('packages' in value)) return false;
  if (!Array.isArray(value.packages)) return false;
  return value.packages.every(
    (item: unknown) =>
      typeof item === 'object' &&
      item !== null &&
      'name' in item &&
      typeof item.name === 'string' &&
      'path' in item &&
      typeof item.path === 'string',
  );
}

function featureFiles(
  base: string,
  name: string,
  request: ScaffoldRequest,
): Record<string, string> {
  if (!request.entry || !request.implementation || !request.test) return {};
  return {
    [`${base}/src/${name}/index.ts`]: request.entry,
    [`${base}/src/${name}/model.ts`]: request.implementation,
    [`${base}/test/${name}/${name}.test.ts`]: request.test,
  };
}

function packageFiles(
  base: string,
  name: string,
  request: ScaffoldRequest,
): Record<string, string> {
  const packageName = `@tinfra/${name}`;
  const configPath = base.startsWith('packages/adapters/')
    ? '../../../tsconfig.base.json'
    : '../../tsconfig.base.json';
  return {
    [`${base}/package.json`]: `${JSON.stringify({ name: packageName, version: '0.0.0', files: ['dist'], type: 'module', types: './dist/index.d.ts', exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } } }, null, 2)}\n`,
    [`${base}/tsconfig.json`]: `${JSON.stringify({ extends: configPath, compilerOptions: { composite: true, rootDir: 'src', outDir: 'dist' }, include: ['src/**/*.ts'] }, null, 2)}\n`,
    [`${base}/README.md`]: `# ${packageName}\n\nMaintainer approval is required before registering this package or publishing its API.\n`,
    ...(request.packageEntry &&
    request.entry &&
    request.implementation &&
    request.test &&
    request.moduleName
      ? {
          [`${base}/src/index.ts`]: request.packageEntry,
          [`${base}/src/${request.moduleName}/index.ts`]: request.entry,
          [`${base}/src/${request.moduleName}/model.ts`]: request.implementation,
          [`${base}/test/${request.moduleName}/${request.name}.test.ts`]: request.test,
        }
      : {}),
  };
}

async function knownProfile(root: string, name: string): Promise<boolean> {
  const policy: unknown = await Bun.file(join(root, 'tooling/policies/policy.json')).json();
  if (typeof policy !== 'object' || policy === null || !('profiles' in policy)) return false;
  const profiles: unknown = policy.profiles;
  return (
    typeof profiles === 'object' &&
    profiles !== null &&
    Object.hasOwn(profiles, name) &&
    name !== 'tooling'
  );
}

async function validatePackage(root: string, request: ScaffoldRequest): Promise<void> {
  if (request.packageName !== undefined) throw new Error('--package is only valid for features');
  if (
    !request.moduleName ||
    !validName.test(request.moduleName) ||
    genericName.test(request.moduleName)
  )
    throw new Error('A valid non-generic --module is required');
  if (!request.profile || !(await knownProfile(root, request.profile)))
    throw new Error('An explicit valid --profile is required');
  if (request.kind === 'adapter' && request.profile !== 'adapter')
    throw new Error('Adapters require the adapter profile');
}

async function planPackage(
  root: string,
  request: ScaffoldRequest,
  registry: Registry,
): Promise<ScaffoldPlan> {
  await validatePackage(root, request);
  const base =
    request.kind === 'adapter' ? `packages/adapters/${request.name}` : `packages/${request.name}`;
  if (await pathExists(join(root, base))) throw new Error(`Target already exists: ${base}`);
  if (registry.packages.some((item) => item.name === `@tinfra/${request.name}`))
    throw new Error(`Package is already registered: @tinfra/${request.name}`);
  return {
    boundary: {
      kind: request.kind,
      name: `@tinfra/${request.name}`,
      path: base,
      profile: request.profile,
      dependencies: [],
      entryPoints: [`${base}/src/index.ts`],
      modules: [
        {
          id: `@tinfra/${request.name}/${request.moduleName}`,
          package: `@tinfra/${request.name}`,
          path: `${base}/src/${request.moduleName}`,
          entryPoints: [`${base}/src/${request.moduleName}/index.ts`],
          allowedModules: [],
        },
      ],
      allowedModules: [],
      approval: 'pending',
    },
    files: packageFiles(base, request.name, request),
  };
}

async function planFeature(
  root: string,
  request: ScaffoldRequest,
  registry: Registry,
): Promise<ScaffoldPlan> {
  if (!request.packageName) throw new Error('--package is required for features');
  const owner = registry.packages.find((item) => item.name === request.packageName);
  if (!owner) throw new Error(`Package is not registered: ${request.packageName}`);
  const base = resolve(root, owner.path);
  const rel = relative(resolve(root, 'packages'), base);
  if (
    !rel ||
    rel.startsWith('..') ||
    resolve(base, 'src', request.name) !== join(base, 'src', request.name)
  )
    throw new Error('Invalid registered package path');
  const source = `${owner.path}/src/${request.name}`;
  if (await pathExists(join(root, source))) throw new Error(`Target already exists: ${source}`);
  return {
    boundary: {
      kind: 'feature',
      id: `${owner.name}/${request.name}`,
      package: owner.name,
      path: source,
      entryPoints: [`${source}/index.ts`],
      allowedModules: [],
      approval: 'pending',
    },
    files: featureFiles(owner.path, request.name, request),
  };
}

function validateSources(request: ScaffoldRequest): void {
  const supplied = [request.entry, request.implementation, request.test];
  if (supplied.some((value) => value !== undefined) && supplied.some((value) => !value?.trim()))
    throw new Error('Entry, implementation and test must all contain source');
  if (
    request.kind !== 'feature' &&
    supplied.some((value) => value !== undefined) &&
    !request.packageEntry?.trim()
  )
    throw new Error('Package proposals require a nonempty package entry');
}

export async function planScaffold(root: string, request: ScaffoldRequest): Promise<ScaffoldPlan> {
  if (!validName.test(request.name))
    throw new Error('Name must be lowercase kebab-case and start with a letter');
  if (genericName.test(request.name)) throw new Error('Name must not be a generic directory');
  if (!(request.kind === 'package' || request.kind === 'adapter' || request.kind === 'feature'))
    throw new Error('Unknown scaffold kind');
  validateSources(request);
  const registry: unknown = await Bun.file(join(root, 'tooling/policies/registry.json')).json();
  if (!isRegistry(registry)) throw new Error('Invalid package registry');
  return request.kind === 'feature'
    ? planFeature(root, request, registry)
    : planPackage(root, request, registry);
}

export async function writeScaffold(root: string, plan: ScaffoldPlan): Promise<void> {
  if (!Object.keys(plan.files).some((path) => path.includes('/test/') && path.endsWith('.test.ts')))
    throw new Error('Cannot write a proposal without supplied entry, implementation and test');
  for (const path of Object.keys(plan.files)) {
    if (await pathExists(join(root, path))) throw new Error(`Target already exists: ${path}`);
  }
  for (const [path, content] of Object.entries(plan.files)) {
    const target = join(root, path);
    await Bun.$`mkdir -p ${dirname(target)}`.quiet();
    // Exception to Bun-only I/O: Bun.write has no exclusive-create mode; 'wx' never overwrites a concurrent creator.
    await writeFile(target, content, { flag: 'wx' });
  }
}

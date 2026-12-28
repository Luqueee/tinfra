import path from 'node:path';
import ts from 'typescript';
import { isRegularFile, listDirectory, pathExists, readText } from './files';
import type { Diagnostic, PackageRecord, Policy, Registry } from './model';

const requiredFiles = ['package.json', 'tsconfig.json', 'README.md'];
const packageEntries = [
  'src',
  'test',
  'typetest',
  'etc',
  'package.json',
  'tsconfig.json',
  'README.md',
  'embedded.json',
  'dist',
  'node_modules',
  'tsconfig.tsbuildinfo',
];

function problem(ruleId: string, file: string, message: string): Diagnostic {
  return { ruleId, path: file, message };
}

/** `<id>-<version>.json`, the pack descriptor of a referenced component release. */
const descriptorName = /^[a-z0-9]+(-[a-z0-9]+)*-\d+\.\d+\.\d+(-[\w.-]+)?(\+[\w.-]+)?\.json$/;

function allowedNativeEntry(
  entry: { name: string; isDirectory: boolean },
  registered: boolean,
): boolean {
  return registered && ['analyzer', 'components'].includes(entry.name) && entry.isDirectory;
}

async function checkDescriptors(
  root: string,
  directory: string,
  diagnostics: Diagnostic[],
): Promise<void> {
  if (!(await pathExists(path.join(root, directory)))) return;
  const message = 'Unauthorized entry; only <id>-<version>.json component descriptors belong here.';
  for (const entry of await listDirectory(path.join(root, directory))) {
    if (!entry.isFile || !descriptorName.test(entry.name))
      diagnostics.push(problem('PROFILE-003', `${directory}/${entry.name}`, message));
  }
}

async function checkRoot(
  root: string,
  owner: string,
  diagnostics: Diagnostic[],
  nativeGoAnalyzer = false,
): Promise<void> {
  const files = nativeGoAnalyzer ? [...requiredFiles, 'analyzer/go.mod'] : requiredFiles;
  for (const name of files) {
    const file = `${owner}/${name}`;
    if (!(await isRegularFile(path.join(root, file))))
      diagnostics.push(
        problem(
          'PROFILE-002',
          file,
          'Required package file is missing or not a regular file; create the file required by the package profile.',
        ),
      );
  }
  if (!(await pathExists(path.join(root, owner)))) return;
  for (const entry of await listDirectory(path.join(root, owner))) {
    if (!packageEntries.includes(entry.name) && !allowedNativeEntry(entry, nativeGoAnalyzer))
      diagnostics.push(
        problem(
          'PROFILE-003',
          `${owner}/${entry.name}`,
          'Unauthorized package-root entry; move it to an approved directory.',
        ),
      );
  }
  if (nativeGoAnalyzer) await checkDescriptors(root, `${owner}/components`, diagnostics);
}

async function checkModuleBarrel(
  root: string,
  index: string,
  diagnostics: Diagnostic[],
): Promise<void> {
  if (!(await pathExists(path.join(root, index)))) return;
  const sourceFile = ts.createSourceFile(
    index,
    await readText(path.join(root, index)),
    ts.ScriptTarget.Latest,
    true,
  );
  if (!sourceFile.statements.some(ts.isExportDeclaration))
    diagnostics.push(
      problem(
        'MODULE-009',
        index,
        'A module barrel must contain explicit named exports; export its authorized entry points.',
      ),
    );
}

async function checkModule(
  root: string,
  item: string,
  registry: Registry,
  diagnostics: Diagnostic[],
): Promise<void> {
  const module = registry.modules.find((candidate) => candidate.path === item);
  if (!module) {
    diagnostics.push(
      problem(
        'MODULE-008',
        item,
        'First-level source module is unregistered; request approval and register its ownership.',
      ),
    );
    return;
  }
  const index = `${item}/index.ts`;
  if (!module.entryPoints.includes(index) || !(await pathExists(path.join(root, index))))
    diagnostics.push(
      problem(
        'MODULE-009',
        index,
        'A registered module requires its explicit index.ts entry point.',
      ),
    );
  await checkModuleBarrel(root, index, diagnostics);
  const children = await listDirectory(path.join(root, item));
  if (!children.some((child) => child.name !== 'index.ts'))
    diagnostics.push(
      problem(
        'MODULE-010',
        item,
        'Empty functional module; remove it or implement its cohesive responsibility.',
      ),
    );
}

async function checkSource(
  root: string,
  owner: string,
  registry: Registry,
  diagnostics: Diagnostic[],
): Promise<void> {
  const source = `${owner}/src`;
  if (!(await pathExists(path.join(root, source)))) return;
  for (const entry of await listDirectory(path.join(root, source))) {
    const item = `${source}/${entry.name}`;
    if (entry.isDirectory) await checkModule(root, item, registry, diagnostics);
    else if (!entry.isFile || entry.name !== 'index.ts')
      diagnostics.push(
        problem(
          'MODULE-007',
          item,
          'Package source roots may contain only index.ts and registered functional modules; move implementation into a module.',
        ),
      );
  }
}

async function checkTestLayout(
  root: string,
  owner: string,
  registry: Registry,
  diagnostics: Diagnostic[],
): Promise<void> {
  const modules = registry.modules
    .filter((item) => item.path.startsWith(`${owner}/src/`))
    .map((item) => path.basename(item.path));
  if (modules.length === 0) return;
  for (const kind of ['test', 'typetest']) {
    const directory = path.join(root, owner, kind);
    if (!(await pathExists(directory))) continue;
    for (const entry of await listDirectory(directory)) {
      if (kind === 'typetest' && entry.isFile && entry.name === 'tsconfig.json') continue;
      if (!entry.isDirectory || !modules.includes(entry.name))
        diagnostics.push(
          problem(
            'PROFILE-006',
            `${owner}/${kind}/${entry.name}`,
            'Tests must mirror a registered functional module; move this entry under its owning module.',
          ),
        );
    }
  }
}

function checkProfile(
  item: PackageRecord,
  policy: Policy,
  registry: Registry,
  diagnostics: Diagnostic[],
): void {
  const profile =
    item.profile && Object.hasOwn(policy.profiles, item.profile)
      ? policy.profiles[item.profile]
      : undefined;
  if (!profile || item.profile === 'tooling') {
    diagnostics.push(
      problem(
        'PROFILE-001',
        item.path,
        'Invalid or missing workspace package profile; choose a registered non-tooling profile.',
      ),
    );
    return;
  }
  for (const dependency of item.dependencies) {
    const target = registry.packages.find((candidate) => candidate.name === dependency);
    if (!target?.profile || !profile.allowedProfiles.includes(target.profile))
      diagnostics.push(
        problem(
          'PROFILE-004',
          item.path,
          `Dependency ${dependency} is forbidden by profile ${item.profile}; use an approved dependency boundary.`,
        ),
      );
  }
  checkLibraryEntry(item, diagnostics);
}
function checkLibraryEntry(item: PackageRecord, diagnostics: Diagnostic[]): void {
  if (item.profile !== 'cli' && !item.entryPoints.includes(`${item.path}/src/index.ts`))
    diagnostics.push(
      problem(
        'PROFILE-005',
        item.path,
        'The package must register src/index.ts as a public entry.',
      ),
    );
}

export async function profileDiagnostics(
  root: string,
  policy: Policy,
  registry: Registry,
): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  for (const item of registry.packages) {
    await checkRoot(root, item.path, diagnostics, item.nativeGoAnalyzer);
    await checkSource(root, item.path, registry, diagnostics);
    await checkTestLayout(root, item.path, registry, diagnostics);
    checkProfile(item, policy, registry, diagnostics);
  }
  for (const source of registry.toolingRoots ?? []) {
    const owner = path.dirname(source);
    if (registry.toolingProfiles?.[source] !== 'tooling')
      diagnostics.push(
        problem(
          'PROFILE-001',
          source,
          'Tooling roots must declare the tooling profile in the registry.',
        ),
      );
    await checkRoot(root, owner, diagnostics);
    await checkSource(root, owner, registry, diagnostics);
    await checkTestLayout(root, owner, registry, diagnostics);
  }
  return diagnostics;
}

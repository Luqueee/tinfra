import path from 'node:path';
import ts from 'typescript';
import { listDirectory, pathExists, readText } from '../registry/files';
import type { Diagnostic } from '../registry/model';

/** Names every engine folder may hold; the ones in `required` must exist. */
const engineFiles = { required: ['index', 'ENGINE'], optional: ['model'] };
/** Names every transport folder (`cli`, `api`) may hold. */
const transportFiles = {
  required: ['index', 'runtime', 'adapter'],
  optional: ['loader', 'model', 'client', 'streams'],
};

type Listing = { files: string[]; dirs: string[] };

async function list(root: string, dir: string): Promise<Listing> {
  const entries = await listDirectory(path.join(root, dir));
  const files = entries.filter((e) => e.isFile && e.name.endsWith('.ts'));
  return {
    files: files.map((e) => e.name.slice(0, -3)),
    dirs: entries.filter((e) => e.isDirectory).map((e) => e.name),
  };
}

export async function children(root: string, dir: string): Promise<string[]> {
  return (await pathExists(path.join(root, dir))) ? (await list(root, dir)).dirs.toSorted() : [];
}

export async function folder(
  root: string,
  dir: string,
  rule: string,
  names: { required: string[]; optional: string[] },
): Promise<Diagnostic[]> {
  const present = (await list(root, dir)).files;
  const allowed = new Set([...names.required, ...names.optional]);
  return [
    ...names.required
      .filter((name) => !present.includes(name))
      .map((name) => ({
        ruleId: rule,
        path: dir,
        message: `Missing ${name}.ts; every folder of this kind has the same files.`,
      })),
    ...present
      .filter((name) => !allowed.has(name))
      .map((name) => ({
        ruleId: rule,
        path: `${dir}/${name}.ts`,
        message: `Unexpected file name; allowed: ${[...allowed].toSorted().join(', ')}.`,
      })),
  ];
}

type Mirrored = { readonly source: string; readonly tests: string };
const infrastructure = 'packages/tinfra/src/infrastructure';
async function transportDiagnostics(
  root: string,
  layout: Mirrored,
  engine: string,
  transport: string,
): Promise<Diagnostic[]> {
  const dir = `${layout.source}/engines/${engine}/${transport}`;
  const tests = `${layout.tests}/engines/${engine}/${transport}`;
  const hasLoader = await Bun.file(path.join(root, dir, 'loader.ts')).exists();
  const expected = ['runtime', ...(hasLoader ? ['loader'] : [])];
  const present = await Promise.all(
    expected.map((name) => Bun.file(path.join(root, tests, `${name}.test.ts`)).exists()),
  );
  return [
    ...(await folder(root, dir, 'ENGINE-002', transportFiles)),
    ...expected
      .filter((_, index) => !present[index])
      .map((name) => ({
        ruleId: 'ENGINE-003',
        path: `${tests}/${name}.test.ts`,
        message: `Missing test: ${dir}/${name}.ts must have it, mirrored under test/.`,
      })),
  ];
}

async function unexpectedEntries(
  root: string,
  folderPath: string,
  allowedDirs: string[],
): Promise<Diagnostic[]> {
  return (await listDirectory(path.join(root, folderPath)))
    .filter((entry) =>
      entry.isDirectory
        ? !allowedDirs.includes(entry.name)
        : !entry.isFile || !entry.name.endsWith('.ts'),
    )
    .map((entry) => ({
      ruleId: 'ENGINE-001',
      path: `${folderPath}/${entry.name}`,
      message: 'Unexpected entry in browser engines.',
    }));
}

async function browserEngineFolder(
  root: string,
  dir: string,
  engine: string,
): Promise<Diagnostic[]> {
  const engineDir = `${dir}/${engine}`;
  if (engine === 'shared')
    return [
      ...(await folder(root, engineDir, 'ENGINE-001', {
        required: ['chromium-semantic'],
        optional: ['chrome-for-testing', 'installer', 'provision'],
      })),
      ...(await unexpectedEntries(root, engineDir, [])),
    ];
  return [
    ...(await folder(root, engineDir, 'ENGINE-001', {
      required: ['playwright', 'puppeteer'].includes(engine)
        ? ['driver', 'event', 'page']
        : ['driver', 'events', 'page'].map((name) => `${engine}-${name}`),
      optional: ['playwright', 'puppeteer'].includes(engine) ? ['locators'] : [],
    })),
    ...(await unexpectedEntries(root, engineDir, [])),
  ];
}

async function browserEngineDiagnostics(root: string, dir: string): Promise<Diagnostic[]> {
  if (!(await pathExists(path.join(root, dir)))) return [];
  const dirs = await children(root, dir);
  const folders = await Promise.all(dirs.map((engine) => browserEngineFolder(root, dir, engine)));
  return [
    ...(await folder(root, dir, 'ENGINE-001', { required: ['index', 'lifecycle'], optional: [] })),
    ...(await unexpectedEntries(root, dir, dirs)),
    ...folders.flat(),
  ];
}

async function engineDiagnostics(root: string, layout: Mirrored): Promise<Diagnostic[]> {
  const infra = layout.source === infrastructure;
  const dir = `${layout.source}/engines`;
  const results: Diagnostic[] = [];
  for (const engine of await children(root, dir)) {
    if (infra && (engine === 'engine-api' || engine === 'compose')) continue;
    const engineDir = `${dir}/${engine}`;
    const names = {
      required: engineFiles.required.map((name) => (name === 'ENGINE' ? engine : name)),
      optional: engineFiles.optional,
    };
    results.push(...(await folder(root, engineDir, 'ENGINE-001', names)));
    const transports = (await children(root, engineDir)).filter(
      (transport) => !(infra && engine === 'docker' && transport === 'reaper'),
    );
    for (const transport of transports)
      results.push(...(await transportDiagnostics(root, layout, engine, transport)));
  }
  return results;
}

function isResourceCall(node: ts.Expression | undefined): boolean {
  return (
    node !== undefined &&
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'defineContainerResource'
  );
}

/** The exported value names of a file, and the ones created with `defineContainerResource`. */
async function exportsOf(file: string): Promise<{ values: string[]; resources: string[] }> {
  const source = ts.createSourceFile(file, await readText(file), ts.ScriptTarget.Latest, true);
  const declarations = source.statements
    .filter(ts.isVariableStatement)
    .filter((s) => s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
    .flatMap((s) => [...s.declarationList.declarations])
    .filter((d) => ts.isIdentifier(d.name));
  const name = (d: ts.VariableDeclaration) => d.name.getText(source);
  return {
    values: declarations.map(name),
    resources: declarations.filter((d) => isResourceCall(d.initializer)).map(name),
  };
}

async function resourceDiagnostics(root: string, layout: Mirrored): Promise<Diagnostic[]> {
  const out: Diagnostic[] = [];
  const dir = `${layout.source}/resources`;
  const catalogFile = Bun.file(path.join(root, dir, 'index.ts'));
  const catalog = (await catalogFile.exists()) ? await catalogFile.text() : '';
  for (const category of await children(root, dir)) {
    for (const name of (await list(root, `${dir}/${category}`)).files) {
      const file = `${dir}/${category}/${name}.ts`;
      const { values, resources } = await exportsOf(path.join(root, file));
      if (values.length !== 1 || resources.length !== 1)
        out.push({
          ruleId: 'RESOURCE-001',
          path: file,
          message:
            'A resource file exports exactly one value, created with defineContainerResource.',
        });
      if (!catalog.includes(`'./${category}/${name}'`))
        out.push({
          ruleId: 'RESOURCE-002',
          path: `${dir}/index.ts`,
          message: `The catalog does not export ${category}/${name}; every resource must be listed.`,
        });
      if (
        !(await Bun.file(
          path.join(root, layout.tests, 'resources', category, `${name}.test.ts`),
        ).exists())
      )
        out.push({
          ruleId: 'RESOURCE-003',
          path: `${layout.tests}/resources/${category}/${name}.test.ts`,
          message: `Missing test for ${file}, mirrored under test/.`,
        });
    }
  }
  return out;
}

/** Validate container and browser ports where their implementations live. */
export async function engineShapeDiagnostics(root: string): Promise<Diagnostic[]> {
  const layouts = [
    { source: infrastructure, tests: 'packages/tinfra/test/infrastructure' },
    ...(await children(root, 'packages')).map((name) => ({
      source: `packages/${name}/src`,
      tests: `packages/${name}/test`,
    })),
  ];
  const results = await browserEngineDiagnostics(
    root,
    'packages/tinfra/src/protocols/clients/web-engines',
  );
  for (const layout of layouts)
    results.push(
      ...(await engineDiagnostics(root, layout)),
      ...(await resourceDiagnostics(root, layout)),
    );
  return results;
}

import path from 'node:path';
import ts from 'typescript';
import { readText } from '../registry/files';
import type { Diagnostic } from '../registry/model';
import { children, folder } from './engines';

/**
 * What every driver folder of a family has: files (`loader.ts` exists only when a client library
 * loads lazily) and the tests mirrored under `test/<driver>/`. Only a relational driver has a dialect.
 */
const families = {
  relational: {
    files: {
      required: ['index', 'driver', 'dialect', 'catalog', 'isolation', 'errors'],
      optional: ['loader'],
    },
    tests: ['dialect', 'catalog', 'conformance'],
  },
  keyvalue: {
    files: { required: ['index', 'driver', 'errors'], optional: ['loader'] },
    tests: ['conformance'],
  },
  document: {
    files: { required: ['index', 'driver', 'errors'], optional: ['loader'] },
    tests: ['conformance'],
  },
};
type Family = keyof typeof families;

/** A runtime import means the file could do I/O; a dialect only imports types. */
async function valueImports(file: string): Promise<string[]> {
  const source = ts.createSourceFile(file, await readText(file), ts.ScriptTarget.Latest, true);
  return source.statements
    .filter(ts.isImportDeclaration)
    .filter((statement) => {
      const clause = statement.importClause;
      if (!clause) return true;
      if (clause.isTypeOnly) return false;
      const named = clause.namedBindings;
      const onlyTypes =
        !clause.name &&
        named &&
        ts.isNamedImports(named) &&
        named.elements.every((e) => e.isTypeOnly);
      return !onlyTypes;
    })
    .map((statement) => statement.moduleSpecifier.getText(source));
}

async function driverDiagnostics(
  root: string,
  dir: string,
  tests: string,
  family: Family,
): Promise<Diagnostic[]> {
  const { files, tests: requiredTests } = families[family];
  const exists = (file: string): Promise<boolean> => Bun.file(path.join(root, file)).exists();
  const absent = await Promise.all(
    requiredTests.map(async (name) => !(await exists(`${tests}/${name}.test.ts`))),
  );
  const missing = requiredTests
    .filter((_, index) => absent[index])
    .map((name) => ({
      ruleId: 'DRIVER-002',
      path: `${tests}/${name}.test.ts`,
      message: `Missing test: every driver has ${requiredTests.join(', ')} tests (conformance runs the shared suite).`,
    }));
  if ((await exists(`${dir}/loader.ts`)) && !(await exists(`${tests}/loader.test.ts`)))
    missing.push({
      ruleId: 'DRIVER-002',
      path: `${tests}/loader.test.ts`,
      message: `Missing test: ${dir}/loader.ts must have it, mirrored under test/.`,
    });
  const dialect = path.join(root, dir, 'dialect.ts');
  const impure =
    family === 'relational' && (await Bun.file(dialect).exists())
      ? (await valueImports(dialect)).map((specifier) => ({
          ruleId: 'DRIVER-003',
          path: `${dir}/dialect.ts`,
          message: `A dialect is pure and imports only types; found a runtime import of ${specifier}.`,
        }))
      : [];
  return [...(await folder(root, dir, 'DRIVER-001', files)), ...missing, ...impure];
}

/** Driver implementations share a folder shape, mirrored tests and a pure dialect. */
export async function driverShapeDiagnostics(
  root: string,
  registry: {
    readonly packages: readonly { readonly profile?: string | undefined; readonly path: string }[];
    readonly modules?: readonly { readonly path: string; readonly family?: Family }[];
  },
): Promise<Diagnostic[]> {
  const layouts = [
    {
      source: 'packages/tinfra/src/infrastructure/drivers',
      tests: 'packages/tinfra/test/infrastructure/drivers',
    },
    ...registry.packages
      .filter((pkg) => pkg.profile === 'driver')
      .map(({ path: packagePath }) => ({
        source: `${packagePath}/src`,
        tests: `${packagePath}/test`,
      })),
  ];
  const results: Diagnostic[] = [];
  for (const layout of layouts)
    for (const driver of await children(root, layout.source)) {
      const dir = `${layout.source}/${driver}`;
      results.push(
        ...(await driverDiagnostics(
          root,
          dir,
          `${layout.tests}/${driver}`,
          registry.modules?.find((m) => m.path === dir)?.family ?? 'relational',
        )),
      );
    }
  return results;
}

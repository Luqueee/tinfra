import { Schema } from 'effect';
import ts from 'typescript';
import { exec } from '../../process';
import type { PublicEntry } from '../entries';
import { declarationOptions, resolved } from '../rollup';

/** Each exported name, with the member names it carries (only groups care about them). */
type Exports = ReadonlyMap<string, ReadonlySet<string>>;

/** What one entry exports, at run time and in its declarations. */
export interface Surface {
  readonly name: string;
  readonly esm: Exports;
  readonly values: Exports;
  readonly types: ReadonlySet<string>;
}

function typeOnly(symbol: ts.Symbol): boolean {
  return !!symbol.declarations?.every(
    (node) => ts.isExportSpecifier(node) && (node.isTypeOnly || node.parent.parent.isTypeOnly),
  );
}

function declared(checker: ts.TypeChecker, file: ts.SourceFile): Pick<Surface, 'values' | 'types'> {
  const module = checker.getSymbolAtLocation(file);
  if (!module) throw new Error(`Cannot read the declarations of ${file.fileName}`);
  const values = new Map<string, ReadonlySet<string>>();
  const types = new Set<string>();
  for (const symbol of checker.getExportsOfModule(module)) {
    const target = resolved(checker, symbol);
    if (!target || !(target.flags & ts.SymbolFlags.Value) || typeOnly(symbol)) {
      types.add(symbol.name);
      continue;
    }
    const members = checker.getTypeOfSymbol(target).getProperties();
    values.set(symbol.name, new Set(members.map((member) => member.name)));
  }
  return { values, types };
}

const moduleExports = Schema.Array(
  Schema.Array(Schema.Tuple([Schema.String, Schema.Array(Schema.String)])),
);

/** The export names of each built module, with their members, imported in a process of their own. */
function importedExports(paths: readonly string[]): Exports[] {
  const script = [
    ...paths.map((path, index) => `import * as m${index} from ${JSON.stringify(path)};`),
    'const members = (value) => (Object(value) === value ? Object.getOwnPropertyNames(value) : []);',
    `const modules = [${paths.map((_, index) => `m${index}`).join()}];`,
    'process.stdout.write(JSON.stringify(modules.map((module) =>',
    '  Object.entries(module).map(([name, value]) => [name, members(value)]))));',
  ].join('\n');
  return Schema.decodeUnknownSync(moduleExports)(JSON.parse(exec('bun', ['-e', script]))).map(
    (module) => new Map(module.map(([name, members]) => [name, new Set(members)])),
  );
}

/** Imports each built entry and reads its declarations. */
export function readSurfaces(entries: readonly PublicEntry[]): Surface[] {
  const program = ts.createProgram(
    entries.map((entry) => entry.types),
    declarationOptions,
  );
  const checker = program.getTypeChecker();
  const modules = importedExports(entries.map((entry) => entry.esm));
  return entries.map(({ name, types }, index): Surface => {
    const file = program.getSourceFile(types);
    if (!file) throw new Error(`Missing declarations of ${name}: ${types}`);
    return { name, esm: modules[index] ?? new Map(), ...declared(checker, file) };
  });
}

/**
 * Proves that a consumer can name the types it infers. It installs the packed packages outside the
 * monorepo and compiles, with `declaration: true`, the inferred scenarios and one generated consumer
 * per entry that exports every value, result and member. Run it after `bun run build`:
 *
 *   bun tooling/distribution/src/api/consumer-types/proof.ts
 *
 * `KEEP=1` keeps the installation and the generated consumers.
 */
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import ts from 'typescript';
import { createTempDirectory } from '../../process';
import { publicEntries } from '../entries';
import { Compiler, options } from './compile';
import type { Failure } from './compile';
import { installPacked } from './install';
import { consumerOf } from './walk';

const scenarios = 'tests/distribution';
/** Imports every entry, to read what each one exports. */
const probe = 'probe.ts';
const consumerFile = (entry: string): string =>
  `consumer-${entry.replace(/@/g, '').replace(/\//g, '-')}.ts`;

const report = ({ file, resolution, code, message, line }: Failure): string =>
  `${file} (${resolution}) TS${code}: ${message}\n    ${line}`;

/** The scenarios, which import as a project does, and one generated consumer per entry. */
async function writeConsumers(
  root: string,
  directory: string,
  compiler: Compiler,
  specifiers: readonly string[],
): Promise<string[]> {
  const files: string[] = [];
  for await (const name of new Bun.Glob('inferred-*.ts.txt').scan(join(root, scenarios))) {
    const file = name.replace(/\.txt$/, '');
    await Bun.write(join(directory, file), Bun.file(join(root, scenarios, name)));
    files.push(file);
  }
  const imports = specifiers.map((entry, index) => `import type * as e${index} from '${entry}';`);
  await Bun.write(join(directory, probe), imports.join('\n'));
  const program = compiler.program(
    [probe],
    options(ts.ModuleResolutionKind.NodeNext, ts.ModuleKind.NodeNext),
  );
  const checker = program.getTypeChecker();
  const statements = program.getSourceFile(join(directory, probe))?.statements ?? [];
  for (const [index, entry] of specifiers.entries()) {
    const statement = statements[index];
    const module =
      statement &&
      ts.isImportDeclaration(statement) &&
      checker.getSymbolAtLocation(statement.moduleSpecifier);
    if (!module) throw new Error(`Cannot resolve the installed entry ${entry}`);
    await Bun.write(join(directory, consumerFile(entry)), consumerOf(checker, entry, module));
    files.push(consumerFile(entry));
  }
  return files.toSorted();
}

/**
 * The errors a generated consumer may have, each with its reason. Every other error fails the proof,
 * and a scenario may have none.
 */
const known: readonly { code: number; message: string; reason: string }[] = [
  {
    code: 2339,
    message: "does not exist on type 'never'",
    reason: 'the walk instantiates a generic with its constraints, and `never` has no members',
  },
];

const reasonFor = ({ file, code, message }: Failure): string | undefined =>
  file.startsWith('consumer-')
    ? known.find((item) => item.code === code && message.includes(item.message))?.reason
    : undefined;

/** Once per specifier, so a new entry is proved without being listed here. */
async function prove(
  root: string,
  directory: string,
  specifiers: readonly string[],
): Promise<boolean> {
  const compiler = new Compiler(directory);
  const consumers = await writeConsumers(root, directory, compiler, specifiers);
  const failures = compiler.failures(consumers);
  for (const failure of failures) {
    const reason = reasonFor(failure);
    console.error(`${report(failure)}${reason ? `\n    Known: ${reason}` : ''}`);
  }
  const unknown = failures.filter((failure) => !reasonFor(failure)).length;
  console.log(`${consumers.length} consumers, ${failures.length} errors, ${unknown} not known`);
  return unknown === 0;
}

const root = process.cwd();
const entries = await publicEntries(root);
const directory = await createTempDirectory('tinfra-consumer-types-');
try {
  await installPacked(root, entries, directory);
  const passed = await prove(
    root,
    directory,
    entries.map((entry) => entry.name),
  );
  if (!passed) process.exitCode = 1;
} finally {
  if (Bun.env.KEEP) console.log(`Kept ${directory}`);
  else await rm(directory, { recursive: true, force: true });
}

/**
 * Proves which types a consumer needs to be able to name. It installs the packed packages outside
 * the monorepo, compiles consumers with `declaration: true` that export every inferred value, one
 * entry per consumer, and prints the types without which they do not compile. Before phase 1
 * finishes, the new entries are a prototype built from the inventory. Run it after `bun run build`:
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
import type { Inventory } from '../gates';
import { readInventory } from '../gates';
import { Compiler, options } from './compile';
import type { Failure } from './compile';
import type { Declarations } from './declarations';
import { installPacked } from './install';
import { Prototype } from './prototype';
import { consumerOf } from './walk';

const scenarios = 'tests/distribution';
/** Imports every entry, to read what each one exports. */
const probe = 'probe.ts';
const consumerFile = (entry: string): string =>
  `consumer-${entry.replace(/@/g, '').replace(/\//g, '-')}.ts`;

/** What an error says cannot be written: the name and, when it gives one, where it is declared. */
function unnameable({ message }: Failure): [name: string, path: string | undefined][] {
  const match =
    /without a reference to '([^']+)' from '([^']+)'/.exec(message) ??
    /using (?:private )?name '([^']+)'/.exec(message);
  return match?.[1] ? [[match[1], match[2]]] : [];
}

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
 * The errors that stay when every declaration is public are not about hiding a type. Their lines
 * are dropped, and reported.
 */
async function dropUnrelated(
  directory: string,
  compiler: Compiler,
  consumers: readonly string[],
): Promise<void> {
  const dropped = new Map<string, Set<string>>();
  for (const { file, line, code, message } of compiler.failures(consumers)) {
    // Only the generated lines, one statement each, can be dropped: a scenario has to compile.
    if (!line || !file.startsWith('consumer-'))
      throw new Error(`${file} TS${code}: ${message}\n    ${line}`);
    const lines = dropped.get(file) ?? new Set();
    if (!lines.has(line)) console.log(`Fails with everything public: TS${code} ${line} ${message}`);
    dropped.set(file, lines.add(line));
  }
  for (const [file, lines] of dropped) {
    const path = join(directory, file);
    const text = await Bun.file(path).text();
    const kept = text.split('\n').filter((line) => !lines.has(line));
    await Bun.write(path, kept.join('\n'));
  }
}

interface Need {
  readonly entry: string;
  readonly because: Failure;
}

interface Proof {
  readonly prototype: Prototype;
  readonly declarations: Declarations;
  readonly compiler: Compiler;
  readonly consumers: readonly string[];
}

/** Adds what `failures` say cannot be written, and says whether that was anything new. */
function addNeeds(
  { prototype, declarations }: Proof,
  types: Map<string, Need>,
  failures: readonly Failure[],
): boolean {
  const before = types.size;
  for (const failure of failures)
    for (const [local, path] of unnameable(failure)) {
      const name = declarations.nameOf(local, path);
      if (types.has(name)) continue;
      // A name the inventory does not have belongs to the entry whose consumer needs it.
      const asking = prototype.specifiers.find((item) => consumerFile(item) === failure.file);
      types.set(name, { entry: prototype.ownerOf(name, asking), because: failure });
    }
  return types.size > before;
}

function write(proof: Proof, types: ReadonlyMap<string, Need>, without?: string): Promise<void> {
  const byEntry = new Map<string, Set<string>>();
  for (const [name, { entry }] of types)
    if (name !== without) byEntry.set(entry, (byEntry.get(entry) ?? new Set()).add(name));
  return proof.prototype.write(proof.declarations, byEntry);
}

/** Adds types until the consumers compile, then drops every one they compile without. */
async function required(proof: Proof): Promise<Map<string, Need>> {
  const { compiler, consumers } = proof;
  const types = new Map<string, Need>();
  for (;;) {
    await write(proof, types);
    const failures = compiler.failures(consumers);
    if (failures.length === 0) break;
    if (!addNeeds(proof, types, failures))
      throw new Error(`Consumers do not compile:\n${failures.map(report).join('\n')}`);
    console.error(`${types.size} types needed so far`);
  }
  for (const [name, need] of [...types].toReversed()) {
    await write(proof, types, name);
    const failure = compiler.firstFailure(consumers, need.because.file);
    if (failure) types.set(name, { entry: need.entry, because: failure });
    else types.delete(name);
  }
  await write(proof, types);
  return types;
}

function printNeeds(
  { declarations }: Proof,
  inventory: Inventory,
  types: ReadonlyMap<string, Need>,
): boolean {
  console.log(`Types that must stay public (${types.size}):`);
  const unlisted: string[] = [];
  for (const [name, { entry, because }] of [...types].toSorted(([a], [b]) => a.localeCompare(b))) {
    const today = declarations.exportedToday(name) ? '' : ' (not exported today)';
    console.log(`- ${entry}: ${name}${today}\n  ${report(because)}`);
    if (!inventory.entries[entry]?.types?.includes(name)) unlisted.push(`${entry}:${name}`);
  }
  if (unlisted.length === 0) return true;
  console.error(`Not listed as public in the inventory: ${unlisted.join(', ')}`);
  return false;
}

async function provePrototype(
  root: string,
  directory: string,
  inventory: Inventory,
): Promise<boolean> {
  const compiler = new Compiler(directory, true);
  const { prototype, declarations } = await Prototype.create(directory, inventory, compiler);
  // The consumers export what the entries have with no optional type: every value and member.
  await prototype.write(declarations, new Map());
  const consumers = await writeConsumers(root, directory, compiler, prototype.specifiers);
  await prototype.writeAll(declarations);
  await dropUnrelated(directory, compiler, consumers);
  const proof = { prototype, declarations, compiler, consumers };
  const types = await required(proof);
  for (const [entry, names] of prototype.imported)
    console.log(`Imported by our own packages, ${entry}: ${[...names].toSorted().join(', ')}`);
  console.log(`Not built yet, so not proved: ${[...new Set(prototype.absent)].join(', ')}`);
  return printNeeds(proof, inventory, types);
}

/**
 * A scenario has to compile. In a generated consumer only an unnameable type fails the proof: its
 * other errors, a function TypeScript cannot name among them, are not about hiding a type.
 */
const hidesType = (failure: Failure): boolean =>
  !failure.file.startsWith('consumer-') ||
  unnameable(failure).some(([name]) => /^[A-Z]/.test(name));

/** Once the entries are real, the consumers have to compile against them. */
async function proveEntries(
  root: string,
  directory: string,
  specifiers: readonly string[],
): Promise<boolean> {
  const compiler = new Compiler(directory);
  const consumers = await writeConsumers(root, directory, compiler, specifiers);
  const failures = compiler.failures(consumers);
  for (const failure of failures) console.error(report(failure));
  const hiding = failures.filter(hidesType).length;
  console.log(`${consumers.length} consumers, ${failures.length} errors, ${hiding} hiding a type`);
  return hiding === 0;
}

const root = process.cwd();
const inventory = await readInventory(root);
const entries = await publicEntries(root);
const directory = await createTempDirectory('tinfra-consumer-types-');
try {
  await installPacked(root, entries, directory);
  const passed = inventory.finishedPhases.includes(1)
    ? await proveEntries(
        root,
        directory,
        entries.map((entry) => entry.name),
      )
    : await provePrototype(root, directory, inventory);
  if (!passed) process.exitCode = 1;
} finally {
  if (Bun.env.KEEP) console.log(`Kept ${directory}`);
  else await rm(directory, { recursive: true, force: true });
}

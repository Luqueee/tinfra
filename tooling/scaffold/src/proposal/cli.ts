import { planScaffold, writeScaffold } from './scaffold';
import type { ScaffoldRequest } from './scaffold';

const valueOptions = [
  '--name',
  '--package',
  '--profile',
  '--module',
  '--package-entry',
  '--entry',
  '--implementation',
  '--test',
];

function parseOptions(args: readonly string[]): { values: Map<string, string>; write: boolean } {
  const values = new Map<string, string>();
  let write = false;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--write' && !write) {
      write = true;
      continue;
    }
    const value = args[index + 1];
    if (
      !argument ||
      !valueOptions.includes(argument) ||
      values.has(argument) ||
      !value ||
      value.startsWith('--')
    )
      throw new Error(`Unknown, duplicate, or incomplete argument: ${argument}`);
    values.set(argument, value);
    index += 1;
  }
  return { values, write };
}

async function readSources(
  values: Map<string, string>,
): Promise<Pick<ScaffoldRequest, 'packageEntry' | 'entry' | 'implementation' | 'test'>> {
  const entry = values.get('--entry');
  const implementation = values.get('--implementation');
  const test = values.get('--test');
  const packageEntry = values.get('--package-entry');
  if (!entry && !implementation && !test) return {};
  if (!entry || !implementation || !test)
    throw new Error('--entry, --implementation and --test must be supplied together');
  return {
    ...(packageEntry === undefined ? {} : { packageEntry: await Bun.file(packageEntry).text() }),
    entry: await Bun.file(entry).text(),
    implementation: await Bun.file(implementation).text(),
    test: await Bun.file(test).text(),
  };
}

async function parseArguments(
  args: readonly string[],
): Promise<{ request: ScaffoldRequest; write: boolean }> {
  const kind = args[0];
  if (kind !== 'package' && kind !== 'adapter' && kind !== 'feature')
    throw new Error('Expected package, adapter, or feature');
  const { values, write } = parseOptions(args.slice(1));
  const name = values.get('--name');
  if (!name) throw new Error('--name is required');
  const packageName = values.get('--package');
  const profile = values.get('--profile');
  const moduleName = values.get('--module');
  const request: ScaffoldRequest = {
    kind,
    name,
    ...(packageName === undefined ? {} : { packageName }),
    ...(profile === undefined ? {} : { profile }),
    ...(moduleName === undefined ? {} : { moduleName }),
    ...(await readSources(values)),
  };
  return { request, write };
}

try {
  const { request, write } = await parseArguments(Bun.argv.slice(2));
  const plan = await planScaffold(process.cwd(), request);
  if (write) await writeScaffold(process.cwd(), plan);
  console.log(JSON.stringify({ mode: write ? 'written' : 'preview', ...plan }, null, 2));
  console.error(
    'Proposed boundary and public API require maintainer approval; registry, dependencies and workspace configuration were not changed.',
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

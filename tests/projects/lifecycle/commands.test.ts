import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as kit from '@tinfra/kit';
import * as sdk from 'tinfra/project';
import { expect, it } from 'vitest';

const bin = fileURLToPath(new URL('../../../packages/cli/dist/commands/bin.js', import.meta.url));

/** The options object of each operation; `discoverWeb` takes positional arguments only. */
interface Options {
  createDemo: NonNullable<Parameters<typeof kit.createDemo>[0]>;
  addProject: kit.AddOptions;
  generateProjects: kit.GenerationOptions;
  checkProjects: kit.GenerationOptions;
  testProjects: kit.TestOptions;
  doctorProjects: kit.DoctorOptions;
  introspectProject: kit.IntrospectionOptions;
  composeInfra: kit.ComposeOptions;
  cleanProjects: kit.CleanupOptions;
  'components.project': kit.ProjectComponentsOptions;
  'components.load': kit.LoadComponentsOptions;
  'components.lock': kit.ComponentOptions;
  'components.build': kit.ComponentOptions;
  'components.verify': kit.ComponentOptions;
  'components.pack': kit.ComponentOptions;
  'cache.pull': NonNullable<Parameters<typeof kit.cache.pull>[0]>;
  'cache.list': kit.CacheOptions;
  'cache.verify': kit.CacheOptions;
  'cache.remove': NonNullable<Parameters<typeof kit.cache.remove>[0]>;
  'cache.prune': NonNullable<Parameters<typeof kit.cache.prune>[0]>;
}
type Operation = keyof Options | 'discoverWeb';
/** An operation, or one of its options; the compiler rejects a name that does not exist. */
type Target =
  | Operation
  | { [K in keyof Options]: `${K}.${keyof Options[K] & string}` }[keyof Options]
  | `testProjects.logs.${keyof NonNullable<kit.TestOptions['logs']>}`;
interface Row {
  readonly operations: readonly Operation[];
  readonly args?: readonly Target[];
  readonly flags: Readonly<Record<string, Target>>;
}

const matrix = {
  'create demo': { operations: ['createDemo', 'testProjects'], flags: {} },
  add: {
    operations: ['addProject'],
    args: ['addProject.path'],
    flags: { '--yes': 'addProject.yes', '--run': 'addProject.run' },
  },
  'discover-web': { operations: ['discoverWeb'], flags: {} },
  component: {
    operations: [
      'components.load',
      'components.lock',
      'components.build',
      'components.verify',
      'components.pack',
    ],
    args: ['components.load.file'],
    flags: { '--output': 'components.build.output' },
  },
  cache: {
    operations: [
      'components.load',
      'components.project',
      'cache.pull',
      'cache.list',
      'cache.verify',
      'cache.remove',
      'cache.prune',
    ],
    args: ['components.load.file', 'cache.remove.component'],
    flags: {
      '--only': 'components.project.bindings',
      '--offline': 'cache.pull.offline',
      '--older-than': 'cache.prune.olderThanDays',
    },
  },
  generate: {
    operations: ['generateProjects', 'checkProjects'],
    args: ['generateProjects.project'],
    flags: {
      '--type': 'generateProjects.type',
      '--output': 'generateProjects.output',
      '--check': 'checkProjects',
    },
  },
  test: {
    operations: ['testProjects'],
    args: ['testProjects.files'],
    flags: {
      '--runner': 'testProjects.runner',
      '--only': 'testProjects.only',
      '--generate': 'testProjects.generate',
      '--type': 'testProjects.type',
      '--output': 'testProjects.output',
      '--logs': 'testProjects.logs',
      '--keep-logs': 'testProjects.logs.keep',
      '--redact': 'testProjects.logs.redact',
    },
  },
  doctor: { operations: ['doctorProjects'], flags: { '--only': 'doctorProjects.only' } },
  introspect: {
    operations: ['introspectProject'],
    args: ['introspectProject.name'],
    flags: { '--check': 'introspectProject.check' },
  },
  compose: {
    operations: ['composeInfra'],
    args: ['composeInfra.name', 'composeInfra.files'],
    flags: { '--output': 'composeInfra.output', '--check': 'composeInfra.check' },
  },
  clean: { operations: ['cleanProjects'], flags: {} },
} satisfies Record<string, Row>;

/** Flags that only change what the terminal shows: no operation needs them. */
const presentation = ['--verbose', '--help', '-h'];

const flagsIn = (text: string) => [...new Set(text.match(/--[a-z-]+/g))].toSorted();

/** Each command of the usage text with its flags; `|` separates commands only outside brackets. */
function commandsOf(text: string) {
  const parts = [''];
  let depth = 0;
  for (const char of text.slice(text.indexOf('<') + 1, -1)) {
    if (char === '[' || char === '<') depth += 1;
    if (char === ']' || char === '>') depth -= 1;
    if (char === '|' && depth === 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return Object.fromEntries(
    parts.map((part): [string, string[]] => [part.split(/ [[<]/)[0] ?? '', flagsIn(part)]),
  );
}

it('has a row for every command and behavioral flag of the CLI usage', () => {
  const usage = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' }).stdout.trim();
  const rows = Object.entries(matrix).map(([command, row]) => [
    command,
    Object.keys(row.flags).toSorted(),
  ]);
  expect(commandsOf(usage)).toEqual(Object.fromEntries(rows));
  const global = flagsIn(usage.slice(0, usage.indexOf('<')));
  expect(global.filter((flag) => !presentation.includes(flag))).toEqual([]);
});

it('exposes each listed operation as the same function in tinfra and @tinfra/kit', () => {
  const fromSdk = new Map<string, unknown>(Object.entries(sdk));
  const fromKit = new Map<string, unknown>(Object.entries(kit));
  for (const name of new Set(Object.values(matrix).flatMap((row) => row.operations))) {
    // `components.lock` is a method of the exported `components` object.
    const [owner = '', method] = name.split('.');
    const value = fromSdk.get(owner);
    expect(fromKit.get(owner), name).toBe(value);
    const operation: unknown = method ? Reflect.get(Object(value), method) : value;
    expect(typeof operation, name).toBe('function');
  }
});

it('offers every cache operation as a verb of `tinfra cache`', () => {
  const usage = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' }).stdout;
  const cache = usage.slice(usage.indexOf('cache <'), usage.indexOf('|doctor'));
  // A verb ends at its first argument, which for `prune` is a required flag.
  const verbs = Object.keys(commandsOf(cache)).map((verb) => verb.replace(/ .*/, ''));
  expect(verbs.toSorted()).toEqual(Object.keys(kit.cache).toSorted());
});

it('offers every components operation as a verb of `tinfra component`', () => {
  const usage = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' }).stdout;
  const verbs = /component <([^>]+)>/.exec(usage)?.[1]?.split('|');
  // `load` and `project` only read declarations; every command does that itself.
  const operations = Object.keys(kit.components).filter(
    (name) => !['load', 'project'].includes(name),
  );
  expect(verbs?.toSorted()).toEqual(operations.toSorted());
});

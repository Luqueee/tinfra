import { addProject, parseAdd } from '../add';
import { createDemo } from '../create';
import { log } from '../report';
import { composeInfra } from './compose';
import { discoverWeb } from 'tinfra';
import { checkProjects, generateProjects } from './generate';
import { cleanProjects, doctorProjects, introspectProject } from './maintenance';
import { testProjects } from './test';
import { logsOf, usage, valueFlag, wantsHelp } from './options';

const runners = ['vitest', 'node:test', 'bun:test'] as const;
const runnerFlag = '--runner=';
const onlyFlag = '--only=';

const accepts = {
  generate: {
    check: true,
    runner: false,
    only: false,
    type: true,
    output: true,
    generate: false,
    logs: false,
    names: [0, 1],
  },
  test: {
    check: false,
    runner: true,
    only: true,
    type: true,
    output: true,
    generate: true,
    logs: true,
    names: [0, Infinity],
  },
  introspect: {
    check: true,
    runner: false,
    only: false,
    type: false,
    output: false,
    generate: false,
    logs: false,
    names: [1, 1],
  },
  compose: {
    check: true,
    runner: false,
    only: false,
    type: false,
    output: true,
    generate: false,
    logs: false,
    names: [2, Infinity],
  },
  doctor: {
    check: false,
    runner: false,
    only: true,
    type: false,
    output: false,
    generate: false,
    logs: false,
    names: [0, 0],
  },
  clean: {
    check: false,
    runner: false,
    only: false,
    type: false,
    output: false,
    generate: false,
    logs: false,
    names: [0, 0],
  },
} as const;

function isCommand(value: string | undefined): value is keyof typeof accepts {
  return value !== undefined && Object.hasOwn(accepts, value);
}

function runnerOf(rest: readonly string[]) {
  const flag = rest.find((argument) => argument.startsWith(runnerFlag))?.slice(runnerFlag.length);
  const runner = runners.find((candidate) => candidate === flag);
  if (flag !== undefined && !runner) throw new Error(usage);
  return runner;
}

function onlyOf(rest: readonly string[]) {
  const flag = rest.find((argument) => argument.startsWith(onlyFlag));
  const only = flag?.slice(onlyFlag.length).split(',');
  if (only?.some((name) => name === '')) throw new Error(usage);
  return only;
}

function allowed(
  rule: (typeof accepts)[keyof typeof accepts],
  flags: {
    readonly check: number;
    readonly runner: boolean;
    readonly only: boolean;
    readonly type: boolean;
    readonly output: boolean;
    readonly generate: number;
    readonly logs: boolean;
  },
): boolean {
  const flagLimits = [
    [flags.check, rule.check],
    [Number(flags.runner), rule.runner],
    [Number(flags.only), rule.only],
    [Number(flags.type), rule.type],
    [Number(flags.output), rule.output],
    [flags.generate, rule.generate],
    [Number(flags.logs), rule.logs],
  ] as const;
  return flagLimits.every(([count, supported]) => count <= Number(supported));
}

function parse(args: readonly string[]) {
  const [command, ...rest] = args;
  if (!isCommand(command)) throw new Error(usage);
  const rule = accepts[command];
  const runner = runnerOf(rest);
  const only = onlyOf(rest);
  const typeFlag = valueFlag(rest, '--type');
  const outputFlag = valueFlag(rest, '--output');
  const logs = logsOf(rest);
  const generates = rest.filter((arg) => arg === '--generate').length;
  const checks = rest.filter((arg) => arg === '--check').length;
  const consumed = new Set([...typeFlag.consumed, ...outputFlag.consumed, ...logs.consumed]);
  const names = rest.filter(
    (arg, index) =>
      !consumed.has(index) &&
      arg !== '--check' &&
      arg !== '--generate' &&
      !arg.startsWith(runnerFlag) &&
      !arg.startsWith(onlyFlag),
  );
  const [min, max] = rule.names;
  const flags = {
    check: checks,
    runner: runner !== undefined,
    only: only !== undefined,
    type: typeFlag.value !== undefined,
    output: outputFlag.value !== undefined,
    generate: generates,
    logs: logs.value !== undefined,
  };
  const unknown = names.find((name) => name.startsWith('-'));
  if (unknown !== undefined) throw new Error(`Unknown option ${unknown}\n${usage}`);
  if (!allowed(rule, flags) || names.length < min || names.length > max) throw new Error(usage);
  const files = command === 'test' ? names : names.slice(1);
  return {
    command,
    check: checks > 0,
    project: command === 'test' ? undefined : names[0],
    runner,
    only,
    type: typeFlag.value,
    output: outputFlag.value,
    generate: generates > 0,
    logs: logs.value,
    files,
  };
}

async function generate(options: Parameters<typeof generateProjects>[0], check: boolean) {
  if (!check) {
    const generated = await generateProjects(options);
    if (generated.length === 0) log.info('Nothing to generate: this config has no sources');
    for (const { files } of generated) log.success(`Generated ${files.join(', ')}`);
    return;
  }
  const checked = await checkProjects(options);
  if (checked.length === 0) log.info('Nothing to generate: this config has no sources');
  const stale = checked.flatMap(({ stale: files }) => files);
  if (stale.length)
    throw new Error(`Generated files are out of date: ${stale.join(', ')}. Run tinfra generate.`);
  const unknown = checked.flatMap(({ unknown: files = [] }) => files);
  if (unknown.length)
    throw new Error(
      `Live web evidence was not checked offline: ${unknown.join(', ')}. Run tinfra test --generate after reviewing the consent notice.`,
    );
  for (const { project: name } of checked) log.success(`Up to date: ${name}`);
}

async function add(args: readonly string[]): Promise<void> {
  const options = parseAdd(args);
  if (options === undefined) throw new Error(usage);
  await addProject(options);
}

async function runDemo(args: readonly string[], signal: AbortSignal): Promise<void> {
  if (args.length !== 2 || args[1] !== 'demo') throw new Error(usage);
  const { cwd, manager } = await createDemo(process.cwd(), signal);
  await testProjects({ cwd, runner: 'node:test', files: ['greeting.test.ts'], signal });
  const command = manager === 'bun' ? 'bun run test' : `${manager} test`;
  log.success(`Demo ready in tinfra-demo. Run cd tinfra-demo && ${command} to try it again.`);
}

type Parsed = ReturnType<typeof parse>;

function runOptions(parsed: Parsed, signal: AbortSignal) {
  const { files, generate: generateSources, logs, only, output, project, runner, type } = parsed;
  return {
    signal,
    files,
    ...(only === undefined ? {} : { only }),
    ...(logs === undefined ? {} : { logs }),
    ...(project === undefined ? {} : { project }),
    ...(runner === undefined ? {} : { runner }),
    ...(type === undefined ? {} : { type }),
    ...(output === undefined ? {} : { output }),
    ...(generateSources ? { generate: true } : {}),
  };
}

async function dispatch(parsed: Parsed, signal: AbortSignal): Promise<void> {
  const { command, check, output, project, files } = parsed;
  if (command === 'clean') {
    await cleanProjects({ signal });
    return;
  }
  if (command === 'compose')
    return composeInfra({
      name: project ?? '',
      files,
      check,
      ...(output === undefined ? {} : { output }),
    });
  if (command === 'introspect') return introspectProject({ signal, name: project ?? '', check });
  if (command === 'doctor') return doctorProjects(runOptions(parsed, signal));
  if (command === 'test') return testProjects(runOptions(parsed, signal));
  return generate(runOptions(parsed, signal), check);
}

export async function main(args: readonly string[], signal: AbortSignal): Promise<void> {
  if (wantsHelp(args)) {
    process.stdout.write(`${usage}\n`);
    return;
  }
  if (args[0] === 'create') return runDemo(args, signal);
  if (args[0] === 'add') return add(args.slice(1));
  if (args[0] === 'discover-web') {
    if (args.length !== 1) throw new Error(usage);
    const result = await discoverWeb(process.cwd(), signal);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  return dispatch(parse(args), signal);
}

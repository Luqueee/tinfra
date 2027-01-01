import { $ } from 'bun';
import { join, resolve } from 'node:path';
import { cases, parseCase } from './case';
import {
  artifact,
  createContainer,
  docker,
  execute,
  executeNetwork,
  prepareContainer,
  removeContainer,
} from './docker';
import type { ExternalCase } from './case';
import { createReport, createTempDirectory, stage } from './stage';
import { stageGo, testGrpcHealth } from './go';
import { bindings } from './generation';

const root = resolve(import.meta.dir, '../../../..');
const git = [
  'git',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.https.allow=always',
  '-c',
  'http.followRedirects=false',
  '-c',
  'core.hooksPath=/dev/null',
];

// The registry and the remote repository are reached over the network, which fails now and then.
const install = ['bun', 'install', '--frozen-lockfile', '--ignore-scripts'];
const fetchArgs = (commit: string) => [...git, 'fetch', '--depth=1', 'origin', commit];

async function cleanup(container: string, temporary: string): Promise<boolean> {
  const success = !container || (await removeContainer(container));
  if (temporary) await $`rm -rf ${temporary}`.quiet();
  return success;
}

interface Context {
  container: string;
  id: string;
  resultDirectory: string;
  result: Record<string, unknown>;
  phase: (name: string) => Promise<void>;
  save: () => Promise<void>;
}

async function prepareSource(context: Context, spec: ExternalCase): Promise<void> {
  const { container, phase, result } = context;
  await phase('dependencies');
  executeNetwork(container, '/work', install, 300_000);
  await phase('clone');
  execute(container, '/work/case', [...git, 'init', '--template=/dev/null', 'repo']);
  execute(container, '/work/case/repo', [...git, 'remote', 'add', 'origin', spec.repository]);
  executeNetwork(container, '/work/case/repo', fetchArgs(spec.commit), 300_000);
  execute(container, '/work/case/repo', [...git, 'checkout', '--detach', 'FETCH_HEAD']);
  const resolved = execute(container, '/work/case/repo', [...git, 'rev-parse', 'HEAD']).trim();
  if (resolved !== spec.commit) throw new Error('Fetched commit mismatch');
  result.resolvedCommit = resolved;
  if (spec.toolchain === 'go1.26.0') {
    await phase('go-dependencies');
    const module = join('/work/case/repo', spec.goModule ?? '.');
    execute(container, module, [...git, 'ls-files', '--error-unmatch', '--', 'go.mod', 'go.sum']);
    execute(
      container,
      module,
      [
        'env',
        'GOPROXY=https://proxy.golang.org',
        'GONOPROXY=none',
        'GONOSUMDB=none',
        'go',
        'mod',
        'download',
      ],
      300_000,
    );
    execute(container, module, [...git, 'diff', '--exit-code', '--', 'go.mod', 'go.sum']);
  }
  await phase('isolation');
  docker(['network', 'disconnect', 'bridge', container]);
  if (spec.toolchain === 'go1.26.0' && context.id !== 'externalGrpcHealth') {
    await phase('go-helper');
    execute(
      container,
      '/work/analyzer',
      ['go', 'build', '-o', '/work/bin/tinfra-go-discovery', './cmd/tinfra-go-discovery'],
      300_000,
    );
  }
}

async function generate(context: Context): Promise<void> {
  const { container, result, phase } = context;
  await phase('generate');
  const start = performance.now();
  try {
    execute(
      container,
      '/work/case',
      ['bun', '/work/packages/cli/dist/commands/bin.js', 'generate'],
      300_000,
    );
  } finally {
    result.generationDurationMs = performance.now() - start;
  }
}

async function saveContract(context: Context): Promise<void> {
  const { container, id, resultDirectory, result, phase, save } = context;
  await phase('artifacts');
  const hashes: Record<string, string> = {};
  const binding = bindings[id] ?? id;
  for (const file of [`${binding}.mjs`, `${binding}.d.mts`]) {
    const data = artifact(container, 'contracts', file);
    await Bun.write(join(resultDirectory, file), data);
    hashes[file] = new Bun.CryptoHasher('sha256').update(data).digest('hex');
    result.artifacts = hashes;
    await save();
  }
}

async function testCase(context: Context, spec: ExternalCase): Promise<void> {
  const { container, id, phase } = context;
  await generate(context);
  await saveContract(context);
  await phase('typecheck');
  execute(
    container,
    '/work/case',
    ['bun', '/work/node_modules/typescript/bin/tsc', '--project', 'tsconfig.json'],
    120_000,
  );
  if (spec.mode === 'e2e') {
    if (spec.toolchain === 'go1.26.0') {
      await phase('go-service-build');
      execute(
        container,
        join('/work/case/repo', spec.goModule ?? '.'),
        [
          'go',
          'build',
          '-mod=readonly',
          '-o',
          '/work/bin/external-service',
          spec.goPackage ? `./${spec.goPackage}` : '.',
        ],
        300_000,
      );
    }
    await phase('test');
    execute(
      container,
      '/work/case',
      [
        'bun',
        '/work/packages/cli/dist/commands/bin.js',
        'test',
        `${id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}.test.ts`,
      ],
      300_000,
    );
  }
}

async function prepareStage(
  directory: string,
  temporary: string,
  spec: ExternalCase,
): Promise<void> {
  const destination = join(temporary, 'stage');
  await stage(root, destination, directory);
  if (spec.toolchain === 'go1.26.0') {
    await stageGo(root, destination);
    await $`mkdir -p ${join(destination, 'bin')}`.quiet();
  }
}

/** Network failures while preparing restart all of it on a new container. */
function setup(
  base: Omit<Context, 'container'>,
  temporary: string,
  spec: ExternalCase,
  track: (container: string) => void,
): Promise<string> {
  const { result, save } = base;
  const retried: { phase: unknown; error: string }[] = [];
  return prepareContainer({
    create: () => createContainer(temporary),
    prepare: async (container) => {
      await base.phase('container');
      docker(['cp', '-a', `${temporary}/stage`, `${container}:/work`]);
      docker(['cp', join(temporary, 'bun'), `${container}:/usr/local/bin/bun`]);
      docker(['start', container]);
      await prepareSource({ ...base, container }, spec);
    },
    track,
    failed: async (error) => {
      retried.push({ phase: result.phase, error: error.message });
      result.retriedAttempts = retried;
      await save();
    },
  });
}

export async function run(id: string): Promise<void> {
  const selected = cases[id];
  if (!Object.hasOwn(cases, id) || !selected) throw new Error('Unknown external case');
  const directory = join(root, selected);
  const { resultDirectory, result, save, phase } = await createReport(root, id);
  let container = '';
  let temporary = '';
  let failure: unknown;
  const base = { id, resultDirectory, result, phase, save };
  await save();
  try {
    const spec = parseCase(await Bun.file(join(directory, 'case.json')).json());
    result.repository = spec.repository;
    result.commit = spec.commit;
    await phase('staging');
    temporary = await createTempDirectory('tinfra-external-');
    await prepareStage(directory, temporary, spec);
    await phase('container');
    container = await setup(base, temporary, spec, (live) => {
      container = live;
    });
    const context = { ...base, container };
    if (id === 'externalGrpcHealth')
      await testGrpcHealth(container, phase, () => generate(context));
    else await testCase(context, spec);
    result.status = 'passed';
    await phase('complete');
  } catch (error) {
    failure = error;
    result.error =
      error instanceof Error && error.message.startsWith('Docker command failed')
        ? error.message
        : 'Case or execution failed';
  } finally {
    if (!(await cleanup(container, temporary))) {
      result.status = 'failed';
      result.phase = 'cleanup';
      result.error = 'Container cleanup failed';
      failure ??= new Error('Container cleanup failed');
    }
    await save();
  }
  if (failure)
    throw new Error(`External case failed in ${String(result.phase)}; result: ${resultDirectory}`, {
      cause: failure,
    });
  console.log(`External case passed; result: ${resultDirectory}`);
}

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as kit from '@tinfra/kit';
import * as sdk from 'tinfra/project';
import { afterAll, expect, it } from 'vitest';
import { scratch } from '../scratch';

const bin = fileURLToPath(new URL('../../../packages/cli/dist/commands/bin.js', import.meta.url));
const roots: string[] = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

function put(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
}

/** Two equal, separate projects: one for the library, one for the command line. */
function twins(files: Record<string, string>): [string, string] {
  const make = () => {
    const root = scratch('.tinfra-commands-');
    roots.push(root);
    put(root, files);
    return root;
  };
  return [make(), make()];
}

const cli = (cwd: string, ...args: string[]) => {
  const run = spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
    timeout: 60_000,
  });
  return { status: run.status, output: run.stdout + run.stderr };
};

/** Every file under `root` with its content. */
const snapshot = (root: string, encoding: 'utf8' | 'base64' = 'utf8') =>
  Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [relative(root, path), readFileSync(path, encoding)]),
  );

const component = {
  'components.ts': `import { defineComponent, componentSources } from 'tinfra/adapters';
export default defineComponent({
  id: 'sample',
  source: componentSources.local(),
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['index.mjs', 'NOTICE'], entry: 'index.mjs' },
});
`,
  'index.mjs': 'export default 1;\n',
  NOTICE: 'notice\n',
};

/** The library and the command line each get their own cache. */
const use = (root: string) => (process.env['TINFRA_CACHE_DIR'] = join(root, 'cache'));

it('cache pull, verify and remove give the same entries and reasons as the library', async () => {
  const [library, command] = twins(component);
  const before = process.env['TINFRA_CACHE_DIR'];
  const pull = async () => {
    const components = await kit.components.load({ cwd: library, file: 'components.ts' });
    for (const root of [library, command]) await kit.components.lock({ cwd: root, components });
    use(library);
    const [pulled] = await kit.cache.pull({ cwd: library, components });
    use(command);
    const printed = cli(command, 'cache', 'pull', 'components.ts');
    if (!pulled) throw new Error('nothing pulled');
    expect(printed.output).toContain(`Installed sample@1.0.0 ${pulled.identity}`);
    return pulled.identity;
  };
  try {
    const first = await pull();
    expect(cli(command, 'cache', 'list').output).toContain(first);
    expect(cli(command, 'cache', 'verify').status).toBe(0);
    for (const root of [library, command]) {
      const entry = join(root, 'cache', 'components', 'v1', first, 'files', 'index.mjs');
      writeFileSync(entry, 'export default 0;\n');
    }
    use(library);
    const [invalid] = await kit.cache.verify();
    expect(invalid?.valid).toBe(false);
    use(command);
    const verified = cli(command, 'cache', 'verify');
    expect(verified.status).toBe(1);
    expect(verified.output).toContain(invalid?.reason?.replaceAll(library, command));
    for (const root of [library, command]) put(root, { 'index.mjs': 'export default 2;\n' });
    const second = await pull();
    const ambiguous = cli(command, 'cache', 'remove', 'sample@1.0.0');
    expect(ambiguous.status).toBe(1);
    expect(ambiguous.output).toContain(`Match: ${first}`);
    expect(ambiguous.output).toContain(`Match: ${second}`);
    expect(cli(command, 'cache', 'remove', first).output).toContain(`Removed ${first}`);
    expect(cli(command, 'cache', 'prune', '--older-than', '0').output).toContain(
      `Removed ${second}`,
    );
    use(library);
    await expect(kit.cache.remove({ component: first })).resolves.toEqual({
      removed: [first],
      skipped: [],
    });
  } finally {
    if (before === undefined) delete process.env['TINFRA_CACHE_DIR'];
    else process.env['TINFRA_CACHE_DIR'] = before;
  }
}, 120_000);

it('component lock, build and pack write the same bytes and report the same drift', async () => {
  const [library, command] = twins(component);
  const exitCode = process.exitCode;
  const options = {
    cwd: library,
    components: await kit.components.load({ cwd: library, file: 'components.ts' }),
  };
  await kit.components.lock(options);
  await kit.components.build(options);
  await kit.components.pack(options);
  for (const verb of ['lock', 'build', 'pack'])
    expect(cli(command, 'component', verb, 'components.ts').status, verb).toBe(0);
  expect(snapshot(library, 'base64')).toEqual(snapshot(command, 'base64'));
  for (const root of [library, command]) put(root, { 'index.mjs': 'export default 2;\n' });
  const failure: unknown = await kit.components.build(options).catch((error: unknown) => error);
  if (!(failure instanceof kit.ComponentError)) throw new Error('build accepted changed input');
  expect(failure.code).toBe('lock-drift');
  const built = cli(command, 'component', 'build', 'components.ts');
  expect(built.status).toBe(1);
  expect(built.output).toContain(failure.message);
  expect(built.output).toContain(failure.hint);
  expect(process.exitCode).toBe(exitCode);
}, 60_000);

it('compose writes the same files and reports the same stale output', async () => {
  const [library, command] = twins({ 'compose.yaml': 'services:\n  db:\n    image: redis:7\n' });
  const exitCode = process.exitCode;
  const options = { cwd: library, name: 'stack', files: ['compose.yaml'] };
  await kit.composeInfra({ ...options, check: false });
  expect(cli(command, 'compose', 'stack', 'compose.yaml').status).toBe(0);
  expect(snapshot(library)).toEqual(snapshot(command));
  for (const root of [library, command])
    put(root, { 'compose.yaml': 'services:\n  other:\n    image: redis:7\n' });
  const failure: unknown = await kit
    .composeInfra({ ...options, check: true })
    .catch((error: unknown) => error);
  const checked = cli(command, 'compose', 'stack', 'compose.yaml', '--check');
  expect(checked.status).toBe(1);
  if (!(failure instanceof Error)) throw new Error('compose --check accepted a stale file');
  expect(checked.output).toContain(failure.message.replaceAll(library, command));
  expect(process.exitCode).toBe(exitCode);
}, 60_000);

it('doctor returns the missing binary that the command line prints', async () => {
  const [library, command] = twins({
    'package.json': '{"type":"module"}',
    'tinfra.config.ts': `import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
export default tinfra.bind('api', service({
  command: ['node', '-e', ''],
  ready: { type: 'started' },
  requires: [{ bin: 'no-such-binary-xyz', hint: 'install it' }],
}));
`,
  });
  const exitCode = process.exitCode;
  expect(await kit.doctorProjects({ cwd: library })).toEqual([
    { binding: 'api', bin: 'no-such-binary-xyz', hint: 'install it' },
  ]);
  const run = cli(command, 'doctor');
  expect(run.status).toBe(1);
  expect(run.output).toContain('✗ api needs `no-such-binary-xyz` in PATH → install it');
  expect(process.exitCode).toBe(exitCode);
}, 60_000);

it('add --yes declares the same project, and nothing is written without an answer', async () => {
  const [library, command] = twins({
    'app/package.json': '{"name":"app","scripts":{"start":"node server.js"}}',
    'app/server.js': "require('node:http').createServer().listen(process.env.PORT);\n",
    'app/.env.example': 'PORT=3000\n',
  });
  const exitCode = process.exitCode;
  const before = snapshot(library);
  await expect(kit.addProject({ cwd: library, path: 'app' })).rejects.toMatchObject({
    code: 'answer-required',
  });
  expect(snapshot(library)).toEqual(before);
  const added = await kit.addProject({ cwd: library, path: 'app', yes: true });
  expect(added).toMatchObject({ name: 'app', chosen: 'process', wrote: true });
  expect(cli(command, 'add', 'app', '--yes').status).toBe(0);
  expect(snapshot(library)).toEqual(snapshot(command));
  expect(process.exitCode).toBe(exitCode);
}, 60_000);

it('add gives the same reason for writing nothing', async () => {
  const [library, command] = twins({ 'lib/package.json': '{"name":"lib","main":"index.js"}' });
  const added = await kit.addProject({ cwd: library, path: 'lib', yes: true });
  expect(added.wrote).toBe(false);
  const run = cli(command, 'add', 'lib', '--yes');
  expect(run.status).toBe(0);
  expect(added.reason).toBeTruthy();
  expect(run.output).toContain(added.reason);
  expect(snapshot(library)).toEqual(snapshot(command));
}, 60_000);

it('the built createDemo pins its own version and stops the installer when cancelled', async () => {
  const [library, cancelled] = twins({
    // Not `bun --version`: Bun ignores the flag before `install` and asks npm for this version.
    'done.cjs': '',
    'wait.cjs': "require('node:net').createServer().listen(0, () => process.stdout.write('up'));",
  });
  const manifest = new URL('../../../packages/tinfra/package.json', import.meta.url);
  const version = /"version": "([^"]+)"/.exec(readFileSync(manifest, 'utf8'))?.[1];
  expect(version).toBeTruthy();
  const { cwd } = await kit.createDemo({
    cwd: library,
    command: [process.execPath, join(library, 'done.cjs')],
  });
  const demo: unknown = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  expect(demo).toHaveProperty('devDependencies.tinfra', version);
  const controller = new AbortController();
  await expect(
    kit.createDemo({
      cwd: cancelled,
      command: [process.execPath, join(cancelled, 'wait.cjs')],
      signal: controller.signal,
      onOutput: () => controller.abort(),
    }),
  ).rejects.toMatchObject({ name: 'AbortError' });
}, 60_000);

it('inspect does not execute the configuration', async () => {
  const [root] = twins({
    'tinfra.config.ts': `import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./executed', import.meta.url), '');
export default {};
`,
  });
  await sdk.inspect(root);
  await kit.inspect(root);
  expect(existsSync(join(root, 'executed'))).toBe(false);
});

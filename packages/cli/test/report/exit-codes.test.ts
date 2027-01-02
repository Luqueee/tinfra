import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const bin = resolve(import.meta.dirname, '../../dist/commands/bin.js');
let cwd = '';

const runners = {
  vitest: "import { vitest as runner } from 'tinfra/vitest';",
  'node:test': "import { nodeTest as runner } from 'tinfra/node-test';",
  'bun:test': "import { bunTest as runner } from 'tinfra/bun-test';",
};

// Resources that fail to start or to stop, with a secret in their failure.
const project = `import { tinfra } from 'tinfra';
const db = (broken) => ({ kind: 'test', config: {}, inputs: {}, provider: {
  kind: 'test', ownership: 'owned', outputs: ['url'],
  acquire: async () => {
    if (broken === 'start') throw new Error('password=hunter2');
    return { outputs: { url: 'x' }, ready: async () => {}, release: async () => {
      if (broken === 'stop') throw new Error('password=hunter2');
    } };
  },
} });
export default tinfra
  .bind('db', db())
  .bind('dead', db('start'))
  .bind('stuck', db('stop'))
  .bind('idle', { ...db(), expect: { used: () => false } });
`;
const head = `import project from './project.mjs';
const test = project.test(runner);
`;

const cases = {
  pass: [0, "test('passes', { needs: ['db'] }, () => {});"],
  assertion: [1, "test('fails', { needs: ['db'] }, () => { throw new Error('assertion-text'); });"],
  config: [2, "test('asks', { needs: ['nothing'] }, () => {});"],
  infrastructure: [3, "test('starts', { needs: ['dead'] }, () => {});"],
  unused: [1, "test('passes', { needs: ['idle'] }, () => {});"],
  release: [
    3,
    "test('fails', { needs: ['stuck'] }, () => { throw new Error('assertion-text'); });",
  ],
  exit: [3, "test('leaves', { needs: ['db'] }, () => process.reallyExit(0));"],
} as const;

const file = (runner: string, name: string) => `${runner.replace(':', '-')}-${name}.test.mjs`;

beforeAll(async () => {
  // Inside the repository, so that the test files resolve `tinfra` as an installed project does.
  cwd = await mkdtemp(resolve('packages/cli/.tinfra-exit-'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'project.mjs'), project);
  await writeFile(join(cwd, 'tinfra.config.ts'), "export { default } from './project.mjs';\n");
  const all = { ...cases, hang: [130, ''] as const };
  for (const [runner, load] of Object.entries(runners))
    for (const [name, [, body]] of Object.entries(all)) {
      const started = JSON.stringify(join(cwd, `${file(runner, name)}.started`));
      const hang = `import { writeFileSync } from 'node:fs';
test('hangs', { needs: ['db'] }, async () => {
  writeFileSync(${started}, '');
  await new Promise((done) => setTimeout(done, 20_000));
});`;
      await writeFile(join(cwd, file(runner, name)), `${load}\n${head}${body || hang}\n`);
    }
});
afterAll(() => rm(cwd, { recursive: true, force: true }));

const args = (runner: string, name: string) => [
  bin,
  'test',
  `--runner=${runner}`,
  file(runner, name),
];

describe.each(Object.keys(runners))('tinfra test with %s', (runner) => {
  it.each(Object.entries(cases))(
    'exits with its code for the case %s',
    (name, [code]) => {
      const result = spawnSync(process.execPath, args(runner, name), { cwd, encoding: 'utf8' });
      const output = `${result.stdout}${result.stderr}`;
      expect(result.status, output).toBe(code);
      if (name === 'release') expect(output).toContain('assertion-text');
      // Only the runner itself may print the failure of the resource; the CLI never does.
      expect(result.stderr.split('\n').filter((line) => line.startsWith('[error]'))).not.toContain(
        expect.stringContaining('hunter2'),
      );
    },
    60_000,
  );

  it('exits with 130 when it is cancelled', async () => {
    const child = spawn(process.execPath, args(runner, 'hang'), { cwd, stdio: 'ignore' });
    const closed = new Promise((done) => child.once('close', done));
    await vi.waitFor(
      () => expect(existsSync(join(cwd, `${file(runner, 'hang')}.started`))).toBe(true),
      {
        timeout: 30_000,
        interval: 50,
      },
    );
    child.kill('SIGINT');
    expect(await closed).toBe(130);
  }, 60_000);
});

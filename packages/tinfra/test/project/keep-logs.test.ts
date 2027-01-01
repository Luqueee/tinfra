import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testProjects } from 'tinfra/project';
import { keepLogs, withLogs, type KeepSettings } from '../../src/project/test-run/logs';
import type { CommandOptions } from '../../src/project/config/options';
import { redactor } from '../../src/project/test-run/redact';

let cwd = '';

// A resource starts when a test asks for it: only then is there a log to keep.
const asking = (body: string) => `import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';
import { nodeTest } from 'tinfra/node-test';
const test = tinfra.bind('api', external({ log: 'unused' })).test(nodeTest);
test('asks', { needs: ['api'] }, () => { ${body} });
`;

beforeAll(async () => {
  // Inside the repository, so that the test files resolve `tinfra` as an installed project does.
  cwd = await mkdtemp(resolve('packages/tinfra/.tinfra-keep-logs-'));
  const entry = JSON.stringify(resolve('packages/tinfra/src/index.ts'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'pass.test.mjs'), asking(''));
  await writeFile(join(cwd, 'fail.test.mjs'), asking("throw new Error('boom');"));
  // The probe service writes its own log, which is removed when it is released, as a real one is.
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tinfra } from ${entry};
const log = join(${JSON.stringify(cwd)}, 'live.log');
export default tinfra.bind('api', {
  kind: 'probe', config: {}, inputs: {},
  provider: { kind: 'probe', ownership: 'owned', outputs: ['log'],
    acquire: async () => {
      writeFileSync(log, 'hello from api\\n');
      return { outputs: { log }, ready: async () => {}, release: async () => rmSync(log) };
    } },
});
`,
  );
});
afterAll(() => rm(cwd, { recursive: true, force: true }));

const runs = (dir: string) => readdir(join(cwd, dir));

describe('tinfra test logs', () => {
  it('copies the logs after a passing run', async () => {
    await testProjects({
      cwd,
      runner: 'node:test',
      files: ['pass.test.mjs'],
      only: ['api'],
      logs: { dir: 'kept-pass' },
    });
    const [run] = await runs('kept-pass');
    expect(await readFile(join(cwd, 'kept-pass', run ?? '', 'api.log'), 'utf8')).toBe(
      'hello from api\n',
    );
  });

  it('copies the logs after a failing run', async () => {
    await expect(
      testProjects({
        cwd,
        runner: 'node:test',
        files: ['fail.test.mjs'],
        only: ['api'],
        logs: { dir: 'kept-fail' },
      }),
    ).rejects.toThrow();
    const [run] = await runs('kept-fail');
    expect(await readFile(join(cwd, 'kept-fail', run ?? '', 'api.log'), 'utf8')).toBe(
      'hello from api\n',
    );
  });

  it('keeps nothing without the option', async () => {
    await testProjects({ cwd, runner: 'node:test', files: ['pass.test.mjs'], only: ['api'] });
    expect(existsSync(join(cwd, 'kept-none'))).toBe(false);
    expect((await readdir(cwd)).filter((name) => name.startsWith('kept-none'))).toEqual([]);
  });
});

describe('keepLogs retention', () => {
  it('keeps the newest runs and leaves foreign entries alone', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-retention-'));
    try {
      for (const old of ['20260101-000000', '20260102-000000', '20260103-000000'])
        await mkdir(join(dir, old));
      await mkdir(join(dir, 'notes'));
      await writeFile(join(dir, '20260101-000001'), 'a file, not a run');
      const log = join(dir, 'source.log');
      await writeFile(log, 'x');
      await keepLogs({ api: { log } }, { dir, keep: 2, now: new Date('2026-12-17T15:45:01Z') });
      expect((await readdir(dir)).toSorted()).toEqual(
        ['20260103-000000', '20260101-000001', '20261217-154501', 'notes', 'source.log'].toSorted(),
      );
      expect(await readFile(join(dir, '20261217-154501', 'api.log'), 'utf8')).toBe('x');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/** `withLogs` with `logs` set always records the output and keeps the settings. */
function recording(...args: Parameters<typeof withLogs>): {
  logs: KeepSettings;
  onOutput: NonNullable<CommandOptions['onOutput']>;
} {
  const { logs, onOutput } = withLogs(...args);
  if (!logs || !onOutput) throw new Error('Expected logs to be set');
  return { logs, onOutput };
}

const secret = 'fake-secret-0123456789';

describe('redactor', () => {
  it('replaces every occurrence by the label', () => {
    const { redact } = redactor(['TOKEN'], { TOKEN: secret });
    expect(redact(`a ${secret} b ${secret}`)).toBe('a <TOKEN> b <TOKEN>');
  });

  it('skips unset and short values and reports their names, never their values', () => {
    const { redact, skipped } = redactor(['SHORT', 'UNSET', 'EMPTY'], {
      SHORT: '1234567',
      EMPTY: '',
    });
    expect(skipped).toEqual(['SHORT', 'UNSET', 'EMPTY']);
    expect(redact('1234567')).toBe('1234567');
    expect(JSON.stringify(skipped)).not.toContain('1234567');
  });

  it('replaces a value that contains another one whole', () => {
    const env = { SHORT: 'abcdefgh', LONG: 'abcdefgh-and-more' };
    expect(redactor(['SHORT', 'LONG'], env).redact('x abcdefgh-and-more y abcdefgh')).toBe(
      'x <LONG> y <SHORT>',
    );
  });
});

describe('kept test output', () => {
  let dir = '';
  beforeAll(async () => void (dir = await mkdtemp(join(tmpdir(), 'tinfra-redact-logs-'))));
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('writes test.log without ANSI, merged in order, redacted across chunks, and forwards the output as is', async () => {
    process.env.TINFRA_TEST_REDACT_SECRET = secret;
    const warnings: string[] = [];
    const forwarded: string[] = [];
    try {
      const { logs, onOutput } = recording(
        {
          logs: { dir, redact: ['TINFRA_TEST_REDACT_SECRET', 'TINFRA_TEST_REDACT_UNSET'] },
          onOutput: (_, chunk) => forwarded.push(chunk),
          onWarning: (m) => warnings.push(m),
        },
        '/',
      );
      onOutput('stdout', '\u001B[32mok\u001B[0m fake-secret-');
      onOutput('stderr', '0123456789 done\n');
      const log = join(dir, 'service.log');
      await writeFile(log, `service saw ${secret}\n`);
      await keepLogs(
        { svc: { log }, test: { log } },
        { ...logs, now: new Date('2026-12-18T10:00:00Z') },
      );
      const run = join(dir, '20261218-100000');
      expect(await readFile(join(run, 'test.log'), 'utf8')).toBe(
        'ok <TINFRA_TEST_REDACT_SECRET> done\n',
      );
      expect(await readFile(join(run, 'svc.log'), 'utf8')).toBe(
        'service saw <TINFRA_TEST_REDACT_SECRET>\n',
      );
      // A resource called `test` cannot overwrite test.log.
      expect(await readFile(join(run, 'test_.log'), 'utf8')).toContain(
        '<TINFRA_TEST_REDACT_SECRET>',
      );
      expect(forwarded.join('')).toBe('\u001B[32mok\u001B[0m fake-secret-0123456789 done\n');
      expect(warnings).toEqual([
        'Not redacting TINFRA_TEST_REDACT_UNSET: it is unset or shorter than 8 characters.',
      ]);
    } finally {
      delete process.env.TINFRA_TEST_REDACT_SECRET;
    }
  });

  it('copies files untouched and writes test.log as printed when nothing is redacted', async () => {
    const out = await mkdtemp(join(dir, 'plain-'));
    const { logs, onOutput } = recording({ logs: { dir: out } }, '/');
    onOutput('stdout', `${secret}\n`);
    const log = join(out, 'a.log');
    await writeFile(log, secret);
    await keepLogs({ a: { log } }, { ...logs, now: new Date('2026-12-18T10:00:00Z') });
    const run = join(out, '20261218-100000');
    expect((await readdir(run)).toSorted()).toEqual(['a.log', 'test.log']);
    expect(await readFile(join(run, 'a.log'), 'utf8')).toBe(secret);
    expect(await readFile(join(run, 'test.log'), 'utf8')).toBe(`${secret}\n`);
  });
});

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const resources = resolve('packages/tinfra/src/infrastructure/index.ts');

const bin = resolve(import.meta.dirname, '../../dist/commands/bin.js');
let dir = '';
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'tinfra-bin-'))));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (...args: string[]) =>
  spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });

it('prints an error as one message on standard error, as plain text without a terminal', () => {
  const result = run('introspect', 'db');
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toMatch(/^\[error\] [\s\S]*tinfra\.config\.ts/);
  expect(result.stderr).not.toContain('\u001B[');
  expect(result.stderr).not.toMatch(/\n\s+at /);
});

it('prints the cause chain without the stack, and --verbose keeps its own format', () => {
  writeFileSync(
    join(dir, 'tinfra.config.ts'),
    "throw new Error('Config failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:5432') });\n",
  );
  try {
    const expected =
      /^\[error\] Cannot load .*tinfra\.config\.ts: [^\n]*\n {2}caused by: Error at tinfra\.config\.ts:1\n/;
    const plain = run('introspect', 'db');
    expect(plain.status).toBe(1);
    expect(plain.stderr).toMatch(expected);
    expect(plain.stderr).not.toMatch(/\n\s+at |Config failed|ECONNREFUSED/);
    const verbose = run('introspect', 'db', '--verbose');
    expect(verbose.status).toBe(1);
    expect(verbose.stderr).toMatch(/\n\s+at /);
    expect(verbose.stderr).not.toMatch(/Config failed|ECONNREFUSED/);
  } finally {
    rmSync(join(dir, 'tinfra.config.ts'), { force: true });
  }
}, 30_000);

it.each([
  ['a `toString` that throws', "{ toString() { throw new Error('no text'); } }"],
  ['a null prototype', 'Object.create(null)'],
])(
  'keeps the failure and its exit code when a cause has %s, also with --verbose',
  (_, cause) => {
    writeFileSync(
      join(dir, 'tinfra.config.ts'),
      `throw new Error('Check failed', { cause: ${cause} });\n`,
    );
    try {
      for (const flags of [[], ['--verbose']]) {
        const result = run('introspect', 'db', ...flags);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Cannot load');
      }
    } finally {
      rmSync(join(dir, 'tinfra.config.ts'), { force: true });
    }
  },
  30_000,
);

it('adds the stack with --verbose, in any position', () => {
  // The usage error is created by this CLI's own code, so its frames are always present. A
  // bundler error from `introspect` can arrive with an empty stack under Bun.
  const result = run('clean', 'extra', '--verbose');
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/\n\s+at /);
  expect(run('--verbose', 'clean', 'extra').stderr).toMatch(/\n\s+at /);
});

it('still rejects a wrong command with the usage, which mentions --verbose', () => {
  const result = run('bogus');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Usage: tinfra [--verbose]');
});

it('takes no arguments for clean', () => {
  const result = run('clean', 'extra');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Usage: tinfra [--verbose]');
});
it('applies the CLI output override to generation and check before the project default', () => {
  const root = mkdtempSync(join(tmpdir(), 'tinfra-output-bin-'));
  try {
    const entry = resolve('packages/tinfra/src/index.ts');
    writeFileSync(join(root, 'package.json'), '{"type":"module"}');
    writeFileSync(
      join(root, 'web.json'),
      JSON.stringify({ version: 1, protocol: 'web', pages: [] }),
    );
    writeFileSync(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
       export default Object.assign(
         tinfra.bind('site', external({url:'http://127.0.0.1:1'}), {
           source: { kind: 'web', path: 'web.json' },
         }),
         { output: 'configured' },
       );`,
    );
    const runIn = (...args: string[]) =>
      spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
    expect(runIn('generate', '--output', 'override').status).toBe(0);
    expect(readFileSync(join(root, 'override/site/web.ts'), 'utf8')).toContain('export');
    expect(existsSync(join(root, 'configured/site/web.ts'))).toBe(false);
    expect(runIn('generate', '--check', '--output', 'override').status).toBe(0);
    const configuredCheck = runIn('generate', '--check');
    expect(configuredCheck.status).toBe(1);
    expect(configuredCheck.stderr).toContain('configured/site/web.ts');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
function composeFixture() {
  const root = mkdtempSync(join(tmpdir(), 'tinfra-compose-bin-'));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(join(root, 'compose.yaml'), 'services:\n  redis:\n    image: redis:7\n');
  writeFileSync(join(root, 'tinfra.config.ts'), 'throw new Error("must not load config");');
  const runIn = (...args: string[]) =>
    spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
  return { root, runIn };
}

it('uses the standalone Compose output override without loading project configuration', () => {
  const { root, runIn } = composeFixture();
  try {
    expect(runIn('compose', 'demo', 'compose.yaml', '--output', 'generated').status).toBe(0);
    expect(readFileSync(join(root, 'generated/demo/infra.ts'), 'utf8')).toContain('redis');
    expect(
      runIn('compose', 'demo', 'compose.yaml', '--output', 'generated', '--check').status,
    ).toBe(0);
    const defaultCheck = runIn('compose', 'demo', 'compose.yaml', '--check');
    expect(defaultCheck.status).toBe(1);
    expect(defaultCheck.stderr).toContain('.tinfra/demo/infra.ts');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('generates and checks standalone Compose output in the default directory', () => {
  const { root, runIn } = composeFixture();
  try {
    expect(runIn('compose', 'demo', 'compose.yaml').status).toBe(0);
    expect(existsSync(join(root, '.tinfra/demo/infra.ts'))).toBe(true);
    expect(runIn('compose', 'demo', 'compose.yaml', '--check').status).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('refuses to overwrite a symbolic link at a standalone Compose output file', () => {
  const { root, runIn } = composeFixture();
  const outside = mkdtempSync(join(tmpdir(), 'tinfra-compose-outside-'));
  try {
    expect(runIn('compose', 'demo', 'compose.yaml', '--output', 'generated').status).toBe(0);
    const externalFile = join(outside, 'infra.ts');
    const outputFile = join(root, 'generated/demo/infra.ts');
    writeFileSync(externalFile, 'preserve');
    rmSync(outputFile);
    symlinkSync(externalFile, outputFile);
    const linkedOutput = runIn('compose', 'demo', 'compose.yaml', '--output', 'generated');
    expect(linkedOutput.status).toBe(1);
    expect(linkedOutput.stderr).toContain('Generated output must be a regular file');
    expect(lstatSync(outputFile).isSymbolicLink()).toBe(true);
    expect(readFileSync(externalFile, 'utf8')).toBe('preserve');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

it('rejects unsafe standalone Compose output roots', () => {
  const { root, runIn } = composeFixture();
  const outside = mkdtempSync(join(tmpdir(), 'tinfra-compose-outside-'));
  try {
    const traversal = runIn('compose', 'demo', 'compose.yaml', '--output', '../outside');
    expect(traversal.status).toBe(1);
    expect(traversal.stderr).toContain('parent-directory traversal');
    symlinkSync(outside, join(root, 'linked'));
    expect(runIn('compose', 'demo', 'compose.yaml', '--output', 'linked').stderr).toContain(
      'Output root must not contain a symbolic link',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});
it('reports partial generation and skips tests after a write failure', () => {
  const root = mkdtempSync(join(tmpdir(), 'tinfra-partial-generation-'));
  try {
    const entry = resolve('packages/tinfra/src/index.ts');
    const marker = JSON.stringify(join(root, 'test-ran'));
    writeFileSync(join(root, 'package.json'), '{"type":"module"}');
    writeFileSync(
      join(root, 'probe.test.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${marker}, 'ran');`,
    );
    writeFileSync(
      join(root, 'tinfra.config.ts'),
      `import { mkdir, writeFile } from 'node:fs/promises';
       import { resolve } from 'node:path';
       import { tinfra } from ${JSON.stringify(entry)};
       const generator = (id, outputs, write) => ({
         id, kind: 'test', name: id, dependsOn: [],
         plan: async ({ outputRoot }) => ({
           outputs: outputs.map((file) => '.tinfra/' + file),
           stale: outputs.map((file) => '.tinfra/' + file),
           write: async () => {
             await mkdir(outputRoot, { recursive: true });
             await write(outputRoot);
             return outputs.map((file) => '.tinfra/' + file);
           },
         }),
       });
       const written = generator('a-written', ['written.txt'], async (root) =>
         writeFile(resolve(root, 'written.txt'), 'written'));
       const failing = generator('b-failing', ['partial.txt', 'failed.txt'], async (root) => {
         await writeFile(resolve(root, 'partial.txt'), 'partial');
         throw new Error('simulated failure at .tinfra/failed.txt');
       });
       const skipped = generator('c-skipped', ['skipped.txt'], async (root) =>
         writeFile(resolve(root, 'skipped.txt'), 'skipped'));
       export default tinfra
         .include({ resources: {}, generator: written })
         .include({ resources: {}, generator: failing })
         .include({ resources: {}, generator: skipped });`,
    );
    const result = spawnSync(
      process.execPath,
      [bin, 'test', '--generate', '--runner=node:test', 'probe.test.mjs'],
      { cwd: root, encoding: 'utf8' },
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Generation failed for b-failing');
    expect(result.stderr).toContain('simulated failure at .tinfra/failed.txt');
    expect(result.stderr).toContain('Completed outputs: .tinfra/written.txt');
    expect(result.stderr).toContain(
      'The failed generator may have partially changed: .tinfra/partial.txt, .tinfra/failed.txt',
    );
    expect(result.stderr).toContain('Not attempted: .tinfra/skipped.txt');
    expect(readFileSync(join(root, '.tinfra/written.txt'), 'utf8')).toBe('written');
    expect(readFileSync(join(root, '.tinfra/partial.txt'), 'utf8')).toBe('partial');
    expect(existsSync(join(root, '.tinfra/failed.txt'))).toBe(false);
    expect(existsSync(join(root, '.tinfra/skipped.txt'))).toBe(false);
    expect(existsSync(join(root, 'test-ran'))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('prints the usage and exits 0 for --help or -h, in any position, without starting anything', () => {
  for (const args of [['--help'], ['test', '--help'], ['-h'], ['generate', '--check', '-h']]) {
    const result = run(...args);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: tinfra [--verbose]');
    expect(result.stderr).toBe('');
  }
});

it('refuses an unknown option instead of taking it as a file or a name', () => {
  for (const args of [
    ['test', '--bogus'],
    ['generate', '-x'],
    ['introspect', '--db'],
  ]) {
    const result = run(...args);
    expect(result.status).toBe(args[0] === 'test' ? 2 : 1);
    expect(result.stderr).toContain(`Unknown option ${args.at(-1)}`);
    expect(result.stderr).toContain('Usage: tinfra [--verbose]');
  }
});

it('refuses --keep-logs without --logs, a bad count, and --logs outside test', () => {
  for (const args of [
    ['test', '--keep-logs', '3'],
    ['test', '--logs', 'out', '--keep-logs', '0'],
    ['test', '--logs', 'out', '--keep-logs=x'],
    ['test', '--logs'],
    ['clean', '--logs', 'out'],
  ]) {
    const result = run(...args);
    expect(result.status).toBe(args[0] === 'test' ? 2 : 1);
    expect(result.stderr).toContain('Usage: tinfra [--verbose]');
  }
});

it('refuses --redact without --logs and a name that is not an environment variable', () => {
  for (const args of [
    ['test', '--redact', 'TOKEN'],
    ['test', '--logs', 'out', '--redact', 'A,,B'],
    ['test', '--logs', 'out', '--redact=1BAD'],
    ['test', '--logs', 'out', '--redact'],
  ]) {
    const result = run(...args);
    expect(result.status).toBe(args[0] === 'test' ? 2 : 1);
    expect(result.stderr).toContain('Usage: tinfra [--verbose]');
  }
});

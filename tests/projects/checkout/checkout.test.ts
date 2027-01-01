import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { scratch } from '../scratch';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const fixture = fileURLToPath(new URL('./services/', import.meta.url));
const cli = join(workspace, 'packages/cli/dist/commands/bin.js');

function build(cwd: string, binary: string, target: string): void {
  execFileSync('go', ['build', '-mod=readonly', '-o', binary, target], {
    cwd,
    stdio: 'inherit',
    timeout: 45_000,
  });
}

it('runs the checkout pilot cold and warm against persisted invoices', () => {
  const root = scratch('.checkout-pilot-');
  try {
    cpSync(join(fixture, 'billing'), join(root, 'billing'), { recursive: true });
    for (const name of [
      'app.mjs',
      'order.mjs',
      'invoice.mjs',
      'server.mjs',
      'checkout.test.ts',
      'tinfra.config.ts',
    ])
      copyFileSync(join(fixture, `${name}.txt`), join(root, name));
    const analyzer = process.env.TINFRA_PILOT_ANALYZER ?? join(root, 'analyzer');
    const billing = join(root, 'billing-server');
    build(join(root, 'billing'), billing, '.');
    if (!process.env.TINFRA_PILOT_ANALYZER)
      build(join(workspace, 'packages/tinfra/analyzer'), analyzer, './cmd/tinfra-go-discovery');
    const wrapper = join(root, 'analyzer-wrapper');
    const count = join(root, 'analyzer-count');
    writeFileSync(wrapper, `#!/bin/sh\nprintf x >> '${count}'\nexec '${analyzer}' "$@"\n`);
    chmodSync(wrapper, 0o755);
    const goBin = join(execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim(), 'bin');
    const run = (command: string) =>
      spawnSync(process.execPath, [cli, command], {
        cwd: root,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          ...process.env,
          PATH: `${goBin}:${process.env.PATH ?? ''}`,
          TINFRA_ANALYZER: wrapper,
          BILLING_BINARY: billing,
          CI: 'true',
          NO_COLOR: '1',
        },
      });
    const generated = run('generate');
    expect(generated.status, generated.stdout + generated.stderr).toBe(0);
    const cold = run('test');
    expect(cold.status, cold.stdout + cold.stderr).toBe(0);
    expect(readFileSync(count, 'utf8')).toBe('x');
    execFileSync(
      process.execPath,
      [
        join(workspace, 'node_modules/typescript/bin/tsc'),
        '--ignoreConfig',
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        '--target',
        'esnext',
        '--types',
        'node',
        join(root, 'checkout.test.ts'),
      ],
      { cwd: root, stdio: 'inherit', timeout: 10_000 },
    );
    const outputs = ['orders', 'billing'].flatMap((name) => [
      join(root, '.tinfra', 'contracts', `${name}.mjs`),
      join(root, '.tinfra', name, `source-${createHash('sha256').update(name).digest('hex')}.json`),
    ]);
    const timestamps = outputs.map((path) => statSync(path).mtimeMs);
    const regenerated = run('generate');
    expect(regenerated.status, regenerated.stdout + regenerated.stderr).toBe(0);
    const warm = run('test');
    expect(warm.status, warm.stdout + warm.stderr).toBe(0);
    expect(readFileSync(count, 'utf8')).toBe('x');
    expect(outputs.map((path) => statSync(path).mtimeMs)).toEqual(timestamps);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);

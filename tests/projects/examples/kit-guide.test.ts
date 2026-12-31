import { spawnSync } from 'node:child_process';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, it } from 'vitest';
import { scratch } from '../scratch';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const root = scratch('.tinfra-kit-guide-');
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('the setup script of the guide configures and starts a sample project', () => {
  cpSync(join(workspace, 'examples/kit/sample'), root, { recursive: true });
  const setup = spawnSync('bun', [join(workspace, 'examples/kit/setup.ts'), root], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  expect(setup.stderr).toBe('');
  expect(setup.stdout).toContain('required: GREETING');
  expect(setup.stdout).toContain('ready: greeter');

  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      extends: '../../../tsconfig.base.json',
      compilerOptions: { noEmit: true, types: ['node'] },
      include: ['*.ts'],
    }),
  );
  const tsc = spawnSync(
    join(workspace, 'node_modules/.bin/tsc'),
    ['-p', join(root, 'tsconfig.json')],
    {
      encoding: 'utf8',
    },
  );
  expect(tsc.stdout + tsc.stderr).toBe('');

  writeFileSync(
    join(root, 'run.ts'),
    `import t from './tinfra.config';
await using env = await t.start({ needs: ['greeter'] });
console.log(await (await fetch(env.values.greeter.url)).text());
`,
  );
  const run = spawnSync('bun', ['run.ts'], { cwd: root, encoding: 'utf8', timeout: 60_000 });
  expect(run.stderr).toBe('');
  expect(run.stdout.trim()).toBe('hello');
}, 120_000);

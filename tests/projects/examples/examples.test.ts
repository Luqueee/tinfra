import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const cli = `${workspace}packages/cli/dist/commands/bin.js`;

// `containers` needs Docker, so it is run by hand; the others must keep working as documented.
it.each([
  ['object', 4, []],
  ['http', 2, []],
  ['grpc', 2, ['--generate']],
])(
  'the %s example passes with `tinfra test`',
  (name, tests, flags) => {
    const run = spawnSync(process.execPath, [cli, 'test', ...flags], {
      cwd: `${workspace}examples/${name}`,
      encoding: 'utf8',
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    expect(run.stdout + run.stderr).toContain(`${tests} passed`);
    expect(run.status).toBe(0);
  },
  60_000,
);

import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { scratch } from '../scratch';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const cli = join(workspace, 'packages/cli/dist/commands/bin.js');
const fixture = fileURLToPath(new URL('./services/', import.meta.url));
export const fiberRoot = fileURLToPath(
  new URL('../../generation/fiber/shared-request/app/', import.meta.url),
);

export interface Context {
  readonly root: string;
  readonly analyzer: string;
  readonly billing: string;
  readonly goBin: string;
}

export function setup(): Context {
  const root = scratch('.tinfra-project-');
  const analyzer = join(root, 'analyzer');
  const billing = join(root, 'billing');
  const goBin = join(execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim(), 'bin');
  for (const [cwd, binary, target] of [
    [join(workspace, 'packages/tinfra/analyzer'), analyzer, './cmd/tinfra-go-discovery'],
    [fiberRoot, billing, '.'],
  ]) {
    if (!cwd || !binary || !target) throw new Error('Invalid Go fixture');
    execFileSync('go', ['build', '-mod=readonly', '-o', binary, target], {
      cwd,
      stdio: 'inherit',
      timeout: 45_000,
    });
  }
  for (const file of ['app.mjs', 'order.mjs', 'server.mjs'])
    copyFileSync(join(fixture, `${file}.txt`), join(root, file));
  return { root, analyzer, billing, goBin };
}

export function cleanup(context: Context): void {
  rmSync(context.root, { recursive: true, force: true });
}

export interface Scenario {
  readonly name: string;
  readonly relaxed?: boolean;
  readonly fail?: boolean;
  readonly contracts?: boolean;
  readonly ordersOpenapi?: string;
  readonly billingOpenapi?: string;
  readonly fiber?: readonly {
    readonly name: string;
    readonly root: string;
    readonly analyzer: string;
  }[];
}

function fiberBinding(
  context: Context,
  scenario: Scenario,
  fiber: { readonly name: string; readonly root: string; readonly analyzer: string },
): string {
  const source = {
    kind: 'fiber',
    root: fiber.root,
    analyzer: fiber.analyzer,
    operations: [
      {
        id: scenario.relaxed ? 'refund' : 'byEmail',
        path: scenario.relaxed ? '/api/relaxed' : '/api/strict',
      },
    ],
  };
  const process = {
    cwd: context.root,
    command: [context.billing],
    env: { TINFRA_FIXTURE_PID: `${scenario.name}-${fiber.name}.pid` },
    ready: { type: 'http', path: '/health', timeoutMs: 5000 },
  };
  const openapi = scenario.billingOpenapi
    ? `, openapi: ${JSON.stringify(scenario.billingOpenapi)}`
    : '';
  return `.bind(${JSON.stringify(fiber.name)}, service(${JSON.stringify(process)}), { source: ${JSON.stringify(source)}${scenario.contracts ? ', contract: billingContract' : ''}${openapi} })`;
}

export function configure(context: Context, scenario: Scenario): void {
  const { root, analyzer } = context;
  const { name, relaxed, fail, contracts } = scenario;
  const fibers = scenario.fiber ?? [{ name: 'billing', root: fiberRoot, analyzer }];
  const imports = contracts
    ? ['orders', 'billing']
        .map((id) => `import { contract as ${id}Contract } from './.tinfra/${id}/contract';`)
        .join('\n')
    : '';
  const bindings = fibers.map((fiber) => fiberBinding(context, scenario, fiber)).join('');
  const source = {
    kind: 'express',
    root,
    entry: 'app.mjs',
    operation: { id: relaxed ? 'submit' : 'create', path: '/api/submit' },
  };
  const process = {
    cwd: root,
    command: [globalThis.process.execPath, 'server.mjs'],
    env: {
      TINFRA_FIXTURE_PID: `${name}-orders.pid`,
      TINFRA_FIXTURE_PROJECT: name,
      TINFRA_FIXTURE_FAIL: fail ? 'yes' : 'no',
    },
    ready: { type: 'http', path: '/health', timeoutMs: fail ? 800 : 5000 },
  };
  const openapi = scenario.ordersOpenapi
    ? `, openapi: ${JSON.stringify(scenario.ordersOpenapi)}`
    : '';
  const dependent = scenario.fiber ? '' : `, BILLING_URL: ref(billing, 'url')`;
  const orderService = scenario.fiber
    ? `service(${JSON.stringify(process)})`
    : `({ billing }) => service({ ...${JSON.stringify(process)}, env: { ...${JSON.stringify(process.env)}${dependent} } })`;
  writeFileSync(
    join(root, 'tinfra.config.ts'),
    `import { tinfra, ref } from 'tinfra'; import { service } from 'tinfra/resources';\n${imports}\nexport default tinfra${bindings}.bind('orders', ${orderService}, { source: ${JSON.stringify(source)}${contracts ? ', contract: ordersContract' : ''}${openapi} });\n`,
  );
}

export function installTest(context: Context, name: 'checkout' | 'returns'): void {
  copyFileSync(join(fixture, `${name}.test.ts.txt`), join(context.root, 'active.test.ts'));
}

export function run(context: Context, ...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: context.root,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${context.goBin}:${process.env.PATH ?? ''}`,
      CI: 'true',
      NO_COLOR: '1',
    },
    timeout: 40_000,
  });
}

export function checkTypes(context: Context): void {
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
      ...['orders', 'billing'].map((name) => join(context.root, `.tinfra/${name}/contract.ts`)),
      join(context.root, 'active.test.ts'),
    ],
    { cwd: context.root, stdio: 'inherit', timeout: 20_000 },
  );
}

export function assertReleased(context: Context, name: string): void {
  for (const service of ['orders', 'billing']) {
    const pid = Number(readFileSync(join(context.root, `${name}-${service}.pid`), 'utf8'));
    expect(pid).toBeGreaterThan(0);
    expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
  }
}

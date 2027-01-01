import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const nodeEnv = {
  ...process.env,
  PATH: process.env.PATH?.split(delimiter)
    .filter((entry) => !basename(entry).startsWith('bun-node-'))
    .join(delimiter),
  VITEST_MAX_WORKERS: '1',
};

const contract = {
  version: 1,
  protocol: 'web',
  pages: [
    { id: 'home', path: '/', provenance: { kind: 'declared', source: 'web.json' }, elements: [] },
  ],
};

function probe(runner: string) {
  return `
    import { test } from '${runner}';
    import project from './project.mjs';
    test('opens the generated page', async () => {
      const session = await project.start({ needs: ['site'] });
      await session.values.site.client.open('home');
      await session[Symbol.asyncDispose]();
    });
  `;
}

async function prepareProject(cwd: string, configured: string | undefined) {
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'web.json'), JSON.stringify(contract));
  const tinfraEntry = resolve('packages/tinfra/dist/index.js');
  await writeFile(
    join(cwd, 'project.mjs'),
    `
    import { tinfra } from ${JSON.stringify(tinfraEntry)};
    import { web } from ${JSON.stringify(resolve('packages/tinfra/dist/protocols/index.js'))};
    import { external } from ${JSON.stringify(resolve('packages/tinfra/dist/infrastructure/index.js'))};
    import { writeFile } from 'node:fs/promises';
    const contexts = [];
    const capabilities = { request: false, response: false };
    const driver = {
      name: 'memory', bodyCapabilities: capabilities,
      async launch() {
        return {
          bodyCapabilities: capabilities,
          async newContext() {
            const context = {
              events: (async function* () {})(),
              async newPage() {
                let current = 'about:blank';
                return {
                  native: {},
                  url: () => current,
                  async goto(url) { current = url; await writeFile(new URL('./visited', import.meta.url), url); },
                };
              },
              async close() {},
            };
            contexts.push(context);
            return context;
          },
          async close() { for (const context of contexts) await context.close(); },
        };
      },
    };
    const project = tinfra.bind('site', external({url:'http://127.0.0.1:1234'}, { endpoints: { url: { protocol: 'http' } } }), {
      source: {kind:'web', path:'web.json'}, clientScope:'test',
      client: web.bind(driver),
    });
    export default ${configured === undefined ? 'project' : `Object.assign(project, {output:${JSON.stringify(configured)}})`};
  `,
  );
  await writeFile(join(cwd, 'tinfra.config.ts'), "export { default } from './project.mjs';");
  await writeFile(join(cwd, 'probe.test.mjs'), probe('node:test'));
}

async function expectVisit(cwd: string) {
  expect(await readFile(join(cwd, 'visited'), 'utf8')).toBe('http://127.0.0.1:1234/');
  await rm(join(cwd, 'visited'));
}

function runCli(cwd: string, ...args: string[]) {
  const bin = resolve('packages/cli/dist/commands/bin.js');
  const result = spawnSync('node', [bin, 'test', ...args], {
    cwd,
    encoding: 'utf8',
    env: nodeEnv,
    timeout: 60_000,
  });
  expect(result.status, result.stderr + result.stdout).toBe(0);
}

async function checkOverrideRunners(cwd: string, output: string) {
  // Other Vitest projects clean their own node_modules/.vitest-cache during this run.
  const modules = join(cwd, 'node_modules');
  await mkdir(modules, { recursive: true });
  await symlink(resolve('node_modules/vitest'), join(modules, 'vitest'), 'junction');
  await writeFile(join(cwd, 'probe.vitest.test.mjs'), probe('vitest'));
  runCli(cwd, '--runner=vitest', '--output', output, 'probe.vitest.test.mjs');
  await expectVisit(cwd);
}

it.each([
  { configured: undefined, output: undefined, directory: '.tinfra' },
  { configured: 'configured', output: undefined, directory: 'configured' },
  { configured: 'configured', output: 'override', directory: 'override' },
])(
  'uses $directory for generated clients in test workers',
  async ({ configured, output, directory }) => {
    const cwd = await mkdtemp(join(tmpdir(), 'tinfra-client-output-'));
    try {
      await prepareProject(cwd, configured);
      const args = [
        '--runner=node:test',
        ...(output ? ['--output', output] : []),
        'probe.test.mjs',
      ];
      runCli(cwd, '--generate', ...args);
      await expectVisit(cwd);
      expect(await readFile(join(cwd, directory, 'site/web.json'), 'utf8')).toContain('home');
      if (output !== undefined) {
        runCli(cwd, ...args);
        await expectVisit(cwd);
        await checkOverrideRunners(cwd, output);
      } else {
        const direct = spawnSync('node', ['--test', 'probe.test.mjs'], {
          cwd,
          encoding: 'utf8',
          env: nodeEnv,
          timeout: 60_000,
        });
        expect(direct.status, direct.stderr + direct.stdout).toBe(0);
        await expectVisit(cwd);
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
  90_000,
);

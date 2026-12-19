import { $ } from 'bun';
import { join } from 'node:path';
import { Effect } from 'effect';
import { afterEach, expect, it } from 'bun:test';
import { prepareExample } from '../../src/consumer';
import { createTempDirectory } from '../../src/process';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await $`rm -rf ${root}`.quiet();
});

/** `exists()` is false for directories, so presence is a `stat`. */
const present = (path: string) =>
  Bun.file(path)
    .stat()
    .then(
      () => true,
      () => false,
    );

async function fixture(script: string) {
  const root = await createTempDirectory('tinfra-example-test-');
  roots.push(root);
  await Bun.write(join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/example'] }));
  await Bun.write(
    join(root, 'packages/example/package.json'),
    JSON.stringify({
      name: '@tinfra/example',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
  );
  await Bun.write(
    join(root, 'tooling/policies/registry.json'),
    JSON.stringify({
      packages: [
        {
          name: '@tinfra/example',
          path: 'packages/example',
          dependencies: [],
          entryPoints: ['packages/example/src/index.ts'],
        },
      ],
    }),
  );
  const example = join(root, 'examples/react-router-ssr');
  await Bun.write(
    join(example, 'package.json'),
    JSON.stringify({ dependencies: { '@tinfra/example': '0.0.0' } }),
  );
  await Bun.write(
    join(example, 'external/package-lock.json'),
    JSON.stringify({ packages: { '': {} } }),
  );
  const npm = join(root, 'npm.cjs');
  await Bun.write(npm, script);
  return { root, example, npm };
}

it('links the workspace and refuses to replace an existing installation', async () => {
  const { root, example, npm } = await fixture("require('node:fs').mkdirSync('node_modules')");
  await Effect.runPromise(prepareExample(root, process.execPath, npm));
  expect(
    await Bun.file(join(example, 'node_modules/@tinfra/example/package.json')).text(),
  ).toContain('@tinfra/example');
  await Bun.write(join(example, 'node_modules/sentinel'), 'keep');
  await expect(Effect.runPromise(prepareExample(root, process.execPath, npm))).rejects.toThrow();
  expect(await Bun.file(join(example, 'node_modules/sentinel')).text()).toBe('keep');
});

it('accepts a project reached through a symlinked parent', async () => {
  const { root, example, npm } = await fixture("require('node:fs').mkdirSync('node_modules')");
  const alias = `${root}-alias`;
  await $`ln -s ${root} ${alias}`.quiet();
  roots.push(alias);
  await Effect.runPromise(prepareExample(alias, process.execPath, npm));
  expect(await present(join(example, 'node_modules/@tinfra/example/package.json'))).toBe(true);
});

it('cleans a partially installed owned directory after npm fails', async () => {
  const { root, example, npm } = await fixture(
    "const fs=require('node:fs'); fs.mkdirSync('node_modules'); fs.writeFileSync('node_modules/partial','x'); process.exit(23)",
  );
  await expect(Effect.runPromise(prepareExample(root, process.execPath, npm))).rejects.toThrow(
    'exit code 23',
  );
  expect(await present(join(example, 'node_modules'))).toBe(false);
});

it('rejects a lock that could spawn a git process', async () => {
  const { root, example, npm } = await fixture(
    "require('node:fs').writeFileSync('../../../../started','')",
  );
  await Bun.write(
    join(example, 'external/package-lock.json'),
    JSON.stringify({
      packages: { '': { dependencies: { unsafe: 'git+https://example.test/repo.git' } } },
    }),
  );
  await expect(Effect.runPromise(prepareExample(root, process.execPath, npm))).rejects.toThrow(
    'non-registry dependency',
  );
  expect(await present(join(root, 'started'))).toBe(false);
  expect(await present(join(example, 'node_modules'))).toBe(false);
});

it('waits for npm to exit before cleaning on cancellation', async () => {
  const { root, example, npm } = await fixture(
    "require('node:fs').writeFileSync('started',String(process.pid)); setInterval(()=>{},1000)",
  );
  const controller = new AbortController();
  const result = Effect.runPromise(prepareExample(root, process.execPath, npm), {
    signal: controller.signal,
  });
  let stage = '';
  for (let i = 0; i < 200; i++) {
    const modules = join(example, 'node_modules');
    if (await present(modules)) {
      const name = (
        await Array.fromAsync(
          new Bun.Glob('.prepare-*').scan({ cwd: modules, onlyFiles: false, dot: true }),
        )
      )[0];
      if (name && (await present(join(modules, name, 'started')))) {
        stage = join(modules, name);
        break;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(stage).not.toBe('');
  const pid = Number(await Bun.file(join(stage, 'started')).text());
  controller.abort();
  await expect(result).rejects.toThrow();
  expect(() => process.kill(pid, 0)).toThrow();
  expect(await present(join(example, 'node_modules'))).toBe(false);
});

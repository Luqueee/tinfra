import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

import { checkProjects, generateProjects, testProjects } from 'tinfra/project';

const resources = resolve('packages/tinfra/src/infrastructure/index.ts');

// These tests run the CLI and generate artifacts; a loaded CI runner needs more than the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const login = {
  id: 'login',
  provenance: { kind: 'declared', source: 'web.json' },
  locator: { by: 'role', role: 'button', name: 'Log in' },
} as const;
const observedSave = {
  id: 'button-save',
  provenance: { kind: 'observed', source: 'browser' },
  locator: { by: 'role', role: 'button', name: 'Save' },
} as const;
const contract = {
  version: 1,
  protocol: 'web',
  pages: [
    {
      id: 'home',
      path: '/',
      provenance: { kind: 'declared', source: 'web.json' },
      elements: [login, observedSave],
    },
  ],
};

async function prepareTypedConsumer(cwd: string) {
  await writeFile(
    join(cwd, 'typed.ts'),
    [
      "import type { WebClient } from 'tinfra';",
      "import type { web } from './.tinfra/site/web.js';",
      'declare const client: WebClient<unknown, typeof web>;',
      "const home = await client.open('home');",
      'await home.ui.login.click();',
      "await home.ui['button-save'].click();",
    ].join('\n'),
  );
  await writeFile(
    join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        noEmit: true,
        skipLibCheck: true,
        strict: true,
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        lib: ['ESNext', 'DOM'],
        types: ['node'],
        typeRoots: [resolve('node_modules/@types')],
        paths: {
          tinfra: [resolve('packages/tinfra/src/protocols/clients/web/index.ts')],
          'tinfra/*': [resolve('packages/tinfra/src/protocols/clients/web/index.ts')],
        },
      },
      files: ['typed.ts'],
    }),
  );
  await writeFile(
    join(cwd, 'tsconfig.consumer.json'),
    JSON.stringify({ extends: './tsconfig.json', files: ['consumer.ts'] }),
  );
  return () =>
    spawnSync(process.execPath, ['check', '--no-pretty', '-p', 'tsconfig.json'], {
      cwd,
      encoding: 'utf8',
    });
}

it('checks without writing, writes a typed model and protects owned files', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-web-'));
  try {
    await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
    await writeFile(join(cwd, 'web.json'), JSON.stringify(contract));
    const entry = resolve('packages/tinfra/src/index.ts');
    await writeFile(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};\nexport default tinfra.bind('site', external({url:'http://127.0.0.1:1'}), {source:{kind:'web',path:'web.json'}});`,
    );
    expect(await checkProjects({ cwd })).toEqual([
      { project: 'project view', stale: ['.tinfra/project.d.mts', '.tinfra/project.mjs'] },
      {
        project: 'site',
        stale: [
          '.tinfra/site/tinfra-manifest.json',
          '.tinfra/site/web.json',
          '.tinfra/site/web.ts',
        ],
      },
    ]);
    const bin = resolve('packages/cli/dist/commands/bin.js');
    const run = (...args: string[]) => spawnSync('node', [bin, ...args], { cwd, encoding: 'utf8' });
    const missing = run('generate', 'site', '--check');
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('.tinfra/site/web.ts');
    await expect(readFile(join(cwd, '.tinfra/site/web.ts'))).rejects.toThrow();
    const written = run('generate', 'site');
    expect(written.status, written.stderr).toBe(0);
    expect(await checkProjects({ cwd })).toEqual([
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    expect(run('generate', 'site', '--check').status).toBe(0);
    const model = join(cwd, '.tinfra/site/web.ts');
    const original = await readFile(model, 'utf8');
    const typed = await prepareTypedConsumer(cwd);
    const typedResult = typed();
    expect(typedResult.status, typedResult.stdout + typedResult.stderr).toBe(0);
    const consumer = `import { web } from './.tinfra/site/web';\nconst role: 'button' = web.home.elements.login.locator.role;\nconst observedRole: 'button' = web.home.elements['button-save'].locator.role;\n`;
    await writeFile(join(cwd, 'consumer.ts'), consumer);
    const typecheck = () =>
      spawnSync(process.execPath, ['check', '--no-pretty', '-p', 'tsconfig.consumer.json'], {
        cwd,
        encoding: 'utf8',
      });
    const types = typecheck();
    expect(types.status, types.stdout + types.stderr).toBe(0);
    await writeFile(join(cwd, 'consumer.ts'), `${consumer}web.home.elements.removed;\n`);
    const unknown = typecheck();
    expect(unknown.status).not.toBe(0);
    expect(unknown.stdout).toContain("Property 'removed' does not exist");
    await writeFile(join(cwd, 'consumer.ts'), consumer);
    await writeFile(
      join(cwd, 'web.json'),
      JSON.stringify({ ...contract, pages: [{ ...contract.pages[0], elements: [login] }] }),
    );
    expect((await checkProjects({ cwd })).at(-1)?.stale).toContain('.tinfra/site/web.ts');
    expect(await readFile(model, 'utf8')).toBe(original);
    await generateProjects({ cwd });
    expect(typed().status).not.toBe(0);
    const removed = typecheck();
    expect(removed.status).not.toBe(0);
    expect(removed.stdout).toContain("Property 'button-save' does not exist");
    await writeFile(join(cwd, 'web.json'), JSON.stringify(contract));
    await generateProjects({ cwd });
    await writeFile(model, original + '// edited\n');
    expect((await checkProjects({ cwd })).at(-1)?.stale).toContain('.tinfra/site/web.ts');
    await expect(generateProjects({ cwd })).rejects.toThrow('modified file');
    expect(await readFile(model, 'utf8')).toBe(original + '// edited\n');
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 30_000);

it('refuses handwritten outputs, symbolic links and traversal', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-web-safe-'));
  try {
    await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
    await writeFile(join(cwd, 'web.json'), JSON.stringify(contract));
    const entry = resolve('packages/tinfra/src/index.ts');
    const config = (path: string) =>
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)}; export default tinfra.bind('site', external({url:'http://127.0.0.1:1'}), {source:{kind:'web',path:${JSON.stringify(path)}}});`;
    await writeFile(join(cwd, 'tinfra.config.ts'), config('web.json'));
    await mkdir(join(cwd, '.tinfra/site'), { recursive: true });
    await writeFile(join(cwd, '.tinfra/site/web.ts'), 'handwritten');
    await expect(generateProjects({ cwd })).rejects.toThrow();
    expect(await readFile(join(cwd, '.tinfra/site/web.ts'), 'utf8')).toBe('handwritten');
    await rm(join(cwd, '.tinfra/site'), { recursive: true });
    await symlink(cwd, join(cwd, '.tinfra/site'));
    await expect(checkProjects({ cwd })).rejects.toThrow();
    await writeFile(join(cwd, 'tinfra.config.ts'), config('../outside.json'));
    await rm(join(cwd, '.tinfra/site'));
    await expect(checkProjects({ cwd })).rejects.toThrow('inside the project');
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

it('rejects a web source linked outside the project', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-web-project-'));
  const outside = await mkdtemp(join(tmpdir(), 'tinfra-web-outside-'));
  try {
    await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
    await writeFile(join(outside, 'web.json'), JSON.stringify(contract));
    await symlink(join(outside, 'web.json'), join(cwd, 'web.json'));
    const entry = resolve('packages/tinfra/src/index.ts');
    await writeFile(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)}; export default tinfra.bind('site', external({url:'http://127.0.0.1:1'}), {source:{kind:'web',path:'web.json'}});`,
    );
    await expect(checkProjects({ cwd })).rejects.toThrow('without symbolic links');
    await expect(generateProjects({ cwd })).rejects.toThrow('without symbolic links');
    await expect(readFile(join(cwd, '.tinfra/site/web.ts'))).rejects.toThrow();
    await rm(join(cwd, 'web.json'));
    await symlink(outside, join(cwd, 'linked'));
    await writeFile(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)}; export default tinfra.bind('site', external({url:'http://127.0.0.1:1'}), {source:{kind:'web',path:'linked/web.json'}});`,
    );
    await expect(checkProjects({ cwd })).rejects.toThrow('without symbolic links');
    await expect(generateProjects({ cwd })).rejects.toThrow('without symbolic links');
  } finally {
    await rm(cwd, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
it('uses a configured output root and CLI override, and gates tests on generated artifacts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-output-root-'));
  const outside = await mkdtemp(join(tmpdir(), 'tinfra-output-outside-'));
  try {
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(
      join(root, 'web.json'),
      JSON.stringify({ version: 1, protocol: 'web', pages: [] }),
    );
    const entry = resolve('packages/tinfra/src/index.ts');
    await writeFile(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
       const project = tinfra.bind('site', external({url:'http://127.0.0.1:1'}),
         {source:{kind:'web',path:'web.json'}});
       export default Object.assign(project, {output:'configured'});`,
    );
    const marker = JSON.stringify(join(root, 'test-ran'));
    await writeFile(
      join(root, 'probe.test.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${marker}, 'ran');`,
    );
    await expect(
      testProjects({ cwd: root, runner: 'node:test', files: ['probe.test.mjs'] }),
    ).rejects.toThrow('Generated files are missing or out of date');
    await expect(readFile(join(root, 'test-ran'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await generateProjects({ cwd: root })).toEqual([
      {
        project: 'site',
        files: [
          'configured/site/tinfra-manifest.json',
          'configured/site/web.json',
          'configured/site/web.ts',
        ],
      },
      { project: 'project view', files: ['configured/project.d.mts', 'configured/project.mjs'] },
    ]);
    expect(await checkProjects({ cwd: root })).toEqual([
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    const configuredWeb = await readFile(join(root, 'configured/site/web.ts'), 'utf8');
    await testProjects({
      cwd: root,
      runner: 'node:test',
      files: ['probe.test.mjs'],
      generate: true,
      output: 'override',
      type: 'web',
    });
    expect(await readFile(join(root, 'test-ran'), 'utf8')).toBe('ran');
    expect(await readFile(join(root, 'override/site/web.ts'), 'utf8')).toContain('export');
    expect(await readFile(join(root, 'configured/site/web.ts'), 'utf8')).toBe(configuredWeb);
    expect(await checkProjects({ cwd: root })).toEqual([
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    expect(await checkProjects({ cwd: root, output: 'override' })).toEqual([
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    await expect(generateProjects({ cwd: root, output: '../outside' })).rejects.toThrow(
      'parent-directory traversal',
    );
    await symlink(outside, join(root, 'linked'));
    await expect(checkProjects({ cwd: root, output: 'linked' })).rejects.toThrow(
      'Output root must not contain a symbolic link',
    );
    await expect(generateProjects({ cwd: root, output: 'linked' })).rejects.toThrow(
      'Output root must not contain a symbolic link',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

it('rejects missing, stale and failed generation before starting services or tests', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-web-gate-'));
  try {
    const serviceMarker = join(root, 'service-started');
    const testMarker = join(root, 'test-ran');
    const entry = resolve('packages/tinfra/src/index.ts');
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(
      join(root, 'web.json'),
      JSON.stringify({ version: 1, protocol: 'web', pages: [] }),
    );
    await writeFile(
      join(root, 'server.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(serviceMarker)}, 'started');`,
    );
    await writeFile(
      join(root, 'probe.test.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(testMarker)}, 'ran');`,
    );
    await writeFile(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { service } from ${JSON.stringify(resources)};
       export default tinfra.bind('site', service({
         command: [process.execPath, ${JSON.stringify(join(root, 'server.mjs'))}],
         listen: { port: 43219 }, ready: { type: 'tcp' }
       }), { source: { kind: 'web', path: 'web.json' } });`,
    );
    const run = (generate = false) =>
      testProjects({ cwd: root, runner: 'node:test', files: ['probe.test.mjs'], generate });
    await expect(run()).rejects.toThrow('Generated files are missing or out of date');
    await generateProjects({ cwd: root });
    await writeFile(join(root, '.tinfra/site/web.ts'), 'stale');
    await expect(run()).rejects.toThrow('Generated files are missing or out of date');
    await writeFile(join(root, 'web.json'), '{invalid');
    await expect(run(true)).rejects.toThrow(/JSON/);
    await expect(readFile(serviceMarker)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(testMarker)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('generates web and Express sources together at the selected output root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-mixed-sources-'));
  try {
    const fixtures = resolve('packages/tinfra/test/sources/ts/fixtures/express');
    for (const file of ['app.mjs', 'users.mjs', 'validate-email.mjs']) {
      await copyFile(join(fixtures, `${file}.txt`), join(root, file));
    }
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(
      join(root, 'web.json'),
      JSON.stringify({ version: 1, protocol: 'web', pages: [] }),
    );
    const entry = resolve('packages/tinfra/src/index.ts');
    await writeFile(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
       export default Object.assign(
         tinfra.bind('api', external({url:'http://127.0.0.1:1'}), {
           source: { kind: 'express', root: ${JSON.stringify(root)}, entry: 'app.mjs',
             operation: { id: 'validateEmail', path: '/api/users/validate' } }
         }).bind('site', external({url:'http://127.0.0.1:1'}), {
           source: { kind: 'web', path: 'web.json' }
         }), { output: 'configured' });`,
    );
    const generated = await generateProjects({ cwd: root });
    expect(generated.map(({ project }) => project)).toEqual(['api', 'site', 'project view']);
    const api = await readFile(join(root, 'configured/contracts/api.mjs'), 'utf8');
    const web = await readFile(join(root, 'configured/site/web.ts'), 'utf8');
    expect(api).toContain('validateEmail');
    expect(web).toContain('export');
    expect(await checkProjects({ cwd: root })).toEqual([
      { project: 'api', stale: [] },
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    await generateProjects({ cwd: root, output: 'override' });
    expect(await checkProjects({ cwd: root, output: 'override' })).toEqual([
      { project: 'api', stale: [] },
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    expect(await readFile(join(root, 'configured/contracts/api.mjs'), 'utf8')).toBe(api);
    expect(await readFile(join(root, 'configured/site/web.ts'), 'utf8')).toBe(web);
    expect(await checkProjects({ cwd: root })).toEqual([
      { project: 'api', stale: [] },
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    expect(await readFile(join(root, 'override/contracts/api.mjs'), 'utf8')).toContain(
      'validateEmail',
    );
    expect(await readFile(join(root, 'override/site/web.ts'), 'utf8')).toContain('export');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

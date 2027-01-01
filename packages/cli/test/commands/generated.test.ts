import { lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { checkProjects, generateProjects, testProjects } from 'tinfra/project';

const resources = resolve('packages/tinfra/src/infrastructure/index.ts');

let cwd = '';
const viewFiles = (root: string) => [`${root}/project.d.mts`, `${root}/project.mjs`];
/** The one result of a binding. The project view has its own entry, stale only when `viewStale`. */
function singleResult<T extends { readonly project: string; readonly stale?: readonly string[] }>(
  results: readonly T[],
  viewStale: readonly string[] = [],
): T {
  const [result, view, ...others] = results;
  if (result === undefined || others.length > 0) throw new Error('Expected one binding and a view');
  expect(view?.project).toBe('project view');
  expect(view?.stale ?? []).toEqual(viewStale);
  return result;
}
afterAll(async () => {
  if (cwd) await rm(cwd, { recursive: true, force: true });
});

const outputs = (root: string) =>
  ['contracts/api.d.mts', 'contracts/api.mjs', 'docs/api.json'].map((file) => `${root}/${file}`);

async function expectProtectedContract(file: string) {
  const generated = await readFile(file, 'utf8');
  await writeFile(file, `${generated}stale`);
  const checked = singleResult(await checkProjects({ cwd }));
  expect(checked.stale).toEqual(['.tinfra/contracts/api.mjs']);
  await generateProjects({ cwd });
  expect(await readFile(file, 'utf8')).toBe(generated);
  const handwritten = 'export const handwritten = true;\n';
  await writeFile(file, handwritten);
  await expect(generateProjects({ cwd })).rejects.toThrow(`Refusing to overwrite ${file}`);
  expect(await readFile(file, 'utf8')).toBe(handwritten);
  await rm(file);
  await symlink(join(cwd, 'tinfra.config.ts'), file);
  await expect(generateProjects({ cwd })).rejects.toThrow(`Refusing to overwrite ${file}`);
  expect((await lstat(file)).isSymbolicLink()).toBe(true);
}

// ~3 s idle, but it generates and checks real projects: on a loaded CI runner it went past its old 15 s (PRs #197, #205).
it('generates and checks source-backed bindings', { timeout: 30_000 }, async () => {
  cwd = await mkdtemp(join(tmpdir(), 'tinfra-generated-'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  const entry = resolve('packages/tinfra/src/index.ts');
  const source = 'root0/api.ts';
  const schema = `${source}#/string`;
  const contract = {
    version: 1,
    protocol: 'http',
    sources: [{ id: source, sha256: 'a'.repeat(64) }],
    schemas: [{ id: schema, source, pointer: '/string', schema: { type: 'string' } }],
    operations: [
      {
        id: 'get',
        method: 'GET',
        path: '/users',
        parameters: [],
        responses: [{ status: 200, schema }],
        source,
        pointer: '/get',
      },
    ],
  };
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `
    import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
    const adapters = [{ kind: 'custom', version: '1', fingerprint: async () => undefined,
      discover: async () => ({ contract: ${JSON.stringify(contract)} }) }];
    export default Object.assign(tinfra.bind('api', external({ url: 'http://example.test' }),
      { source: { kind: 'custom' }, openapi: 'docs/api.json' })
      .with({ api: external({ url: 'http://example.test' }) }), { adapters });
  `,
  );
  const missing = singleResult(await checkProjects({ cwd }), viewFiles('.tinfra'));
  expect(missing.stale).toContain('.tinfra/contracts/api.mjs');
  const defaultGeneration = await generateProjects({ cwd, project: 'api' });
  expect(singleResult(defaultGeneration).files).toEqual([
    '.tinfra/contracts/api.d.mts',
    '.tinfra/contracts/api.mjs',
    'docs/api.json',
  ]);
  const file = join(cwd, '.tinfra/contracts/api.mjs');
  expect(await readFile(file, 'utf8')).toContain('get');
  expect(await checkProjects({ cwd })).toEqual([
    { project: 'api', stale: [] },
    { project: 'project view', stale: [] },
  ]);
  expect(singleResult(await generateProjects({ cwd, output: 'build' })).files).toEqual(
    outputs('build'),
  );
  expect(singleResult(await checkProjects({ cwd, output: 'build' })).stale).toEqual([]);
  const currentConfig = await readFile(join(cwd, 'tinfra.config.ts'), 'utf8');
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    currentConfig.replace('{ adapters });', '{ adapters, output: "configured" });'),
  );
  const unwritten = singleResult(await checkProjects({ cwd }), viewFiles('configured'));
  expect(unwritten.stale).toEqual(outputs('configured'));
  expect(singleResult(await generateProjects({ cwd })).files).toEqual(outputs('configured'));
  expect(singleResult(await checkProjects({ cwd })).stale).toEqual([]);
  await rm(join(cwd, 'build'), { recursive: true, force: true });
  const removed = singleResult(await checkProjects({ cwd, output: 'build' }), viewFiles('build'));
  expect(removed.stale).toEqual(outputs('build'));
  expect(singleResult(await generateProjects({ cwd, output: 'build' })).files).toEqual(
    outputs('build'),
  );
  expect(singleResult(await checkProjects({ cwd, output: 'build' })).stale).toEqual([]);
  await writeFile(join(cwd, 'tinfra.config.ts'), currentConfig);
  const document = join(cwd, 'docs/api.json');
  const original = await readFile(document, 'utf8');
  expect(original).toContain('# Generated by tinfra.');
  await writeFile(document, `${original}stale`);
  expect(await checkProjects({ cwd })).toEqual([
    { project: 'api', stale: ['docs/api.json'] },
    { project: 'project view', stale: [] },
  ]);
  expect(await readFile(document, 'utf8')).toBe(`${original}stale`);
  await generateProjects({ cwd });
  expect(await readFile(document, 'utf8')).toBe(original);
  await writeFile(document, 'hand-written');
  await expect(generateProjects({ cwd })).rejects.toThrow('Refusing to overwrite');
  await expect(checkProjects({ cwd })).rejects.toThrow('Refusing to overwrite');
  expect(await readFile(document, 'utf8')).toBe('hand-written');
  await writeFile(document, original);
  await expectProtectedContract(file);
  await expect(generateProjects({ cwd, project: 'unknown' })).rejects.toThrow(
    'Unknown source binding',
  );
  await writeFile(join(cwd, 'tinfra.config.ts'), 'export default { projects: {} };');
  await expect(generateProjects({ cwd })).rejects.toThrow('Legacy config was removed');
  await expect(generateProjects({ cwd })).rejects.toThrow('ADR 0012');
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
     export default tinfra.bind('api', external({ url: 'http://example.test' }), { openapi: 'api.json' });`,
  );
  await expect(generateProjects({ cwd })).rejects.toThrow('OpenAPI output requires a source');
});
it('rejects duplicate generator outputs before writing any binding', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-collision-'));
  try {
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    const entry = resolve('packages/tinfra/src/index.ts');
    const source = 'root0/api.ts';
    const schema = `${source}#/string`;
    const contract = {
      version: 1,
      protocol: 'http',
      sources: [{ id: source, sha256: 'a'.repeat(64) }],
      schemas: [{ id: schema, source, pointer: '/string', schema: { type: 'string' } }],
      operations: [
        {
          id: 'get',
          method: 'GET',
          path: '/users',
          parameters: [],
          responses: [{ status: 200, schema }],
          source,
          pointer: '/get',
        },
      ],
    };
    await writeFile(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
       const adapters = [{kind:'custom',version:'1',fingerprint:async()=>undefined,
         discover:async()=>({contract:${JSON.stringify(contract)}})}];
       const api = external({url:'http://example.test'});
       export default Object.assign(
         tinfra.bind('one', api, {source:{kind:'custom'},openapi:'docs/shared.json'})
           .bind('two', api, {source:{kind:'custom'},openapi:'docs/shared.json'}),
         {adapters});`,
    );
    await expect(generateProjects({ cwd: root })).rejects.toThrow(
      'Generated output collision at docs/shared.json',
    );
    for (const name of ['one', 'two'])
      await expect(readFile(join(root, `.tinfra/contracts/${name}.mjs`))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    await expect(readFile(join(root, 'docs/shared.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const configPath = join(root, 'tinfra.config.ts');
    const config = await readFile(configPath, 'utf8');
    const nestedConfig = config.replace(
      "openapi:'docs/shared.json'}),\n         {adapters});",
      "openapi:'docs/shared.json/child.json'}),\n         {adapters});",
    );
    expect(nestedConfig).not.toBe(config);
    await writeFile(configPath, nestedConfig);
    await expect(generateProjects({ cwd: root })).rejects.toThrow(
      'Generated output collision at docs/shared.json: one and two',
    );
    await expect(readFile(join(root, 'docs/shared.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it('orders generator capabilities by explicit dependencies and checks them before tests', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-generator-dependencies-'));
  try {
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    const entry = resolve('packages/tinfra/src/index.ts');
    const probe = join(root, 'probe-ran');
    await writeFile(
      join(root, 'probe.test.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(probe)}, 'ran');`,
    );
    const config = (generators: string) =>
      `import { readFile, writeFile } from 'node:fs/promises';
       import { join } from 'node:path';
       import { tinfra } from ${JSON.stringify(entry)};
       const make = (id, dependsOn, output) => ({
         id, kind: 'local', name: id, dependsOn,
         plan: async ({ cwd }) => {
           const current = await readFile(join(cwd, output), 'utf8').catch((error) => {
             if (error.code === 'ENOENT') return undefined;
             throw error;
           });
           return {
             outputs: [output],
             stale: current === id ? [] : [output],
             write: async () => {
               if (id === 'b') await readFile(join(cwd, 'a.txt'), 'utf8');
               await writeFile(join(cwd, output), id);
               return [output];
             },
           };
         },
       });
       export default ${generators};`;
    await writeFile(
      join(root, 'tinfra.config.ts'),
      config(`tinfra.include({ resources: {}, generator: make('b', ['a'], 'b.txt') })
        .include({ resources: {}, generator: make('a', [], 'a.txt') })`),
    );
    await expect(
      testProjects({
        cwd: root,
        runner: 'node:test',
        files: ['probe.test.mjs'],
      }),
    ).rejects.toThrow('Generated files are missing or out of date');
    await expect(readFile(probe)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await generateProjects({ cwd: root })).toEqual([
      { project: 'a', files: ['a.txt'] },
      { project: 'b', files: ['b.txt'] },
    ]);
    expect(await readFile(join(root, 'b.txt'), 'utf8')).toBe('b');
    await testProjects({
      cwd: root,
      runner: 'node:test',
      files: ['probe.test.mjs'],
      generate: true,
    });
    expect(await readFile(probe, 'utf8')).toBe('ran');
    await writeFile(
      join(root, 'tinfra.config.ts'),
      config(
        `tinfra.include({ resources: {}, generator: make('needs-missing', ['missing'], 'missing.txt') })`,
      ),
    );
    await rm(probe);
    await expect(
      testProjects({
        cwd: root,
        runner: 'node:test',
        files: ['probe.test.mjs'],
        generate: true,
      }),
    ).rejects.toThrow('Unknown generator dependency');
    await expect(readFile(probe)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(root, 'missing.txt'))).rejects.toMatchObject({
      code: 'ENOENT',
    });

    await writeFile(
      join(root, 'tinfra.config.ts'),
      config(`tinfra.include({ resources: {}, generator: make('a', ['b'], 'cycle-a.txt') })
        .include({ resources: {}, generator: make('b', ['a'], 'cycle-b.txt') })`),
    );
    await expect(generateProjects({ cwd: root })).rejects.toThrow('Generator dependency cycle');
    for (const file of ['cycle-a.txt', 'cycle-b.txt'])
      await expect(readFile(join(root, file))).rejects.toMatchObject({
        code: 'ENOENT',
      });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('rejects unsupported source generator types before writing artifacts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-unsupported-generator-'));
  try {
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    const entry = resolve('packages/tinfra/src/index.ts');
    await writeFile(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
       export default tinfra.bind('api', external({ url: 'http://example.test' }), {
         source: { kind: 'unsupported' },
       });`,
    );
    for (const generate of [false, true]) {
      await expect(testProjects({ cwd: root, type: 'not-a-generator', generate })).rejects.toThrow(
        'No generators found for type "not-a-generator"',
      );
    }
    await expect(generateProjects({ cwd: root, type: 'not-a-generator' })).rejects.toThrow(
      'No generators found for type "not-a-generator"',
    );
    await expect(checkProjects({ cwd: root, type: 'not-a-generator' })).rejects.toThrow(
      'No generators found for type "not-a-generator"',
    );
    await expect(generateProjects({ cwd: root })).rejects.toThrow(
      'Unknown source adapter kind: unsupported',
    );
    await expect(readFile(join(root, '.tinfra/contracts/api.mjs'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

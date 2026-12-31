import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { checkProjects, generateProjects } from 'tinfra/project';

it(
  'plans and checks Compose generation under the shared output root',
  { timeout: 15_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'tinfra-compose-generated-'));
    try {
      await writeFile(join(root, 'package.json'), '{"type":"module"}');
      const tinfraEntry = resolve('packages/tinfra/src/index.ts');
      const composeEntry = resolve(
        'packages/tinfra/src/project/generation/compose-adapter/compose.ts',
      );
      const first = join(root, 'compose.yaml');
      const second = join(root, 'override.yaml');
      await writeFile(first, 'services:\n  db:\n    image: postgres:16\n');
      await writeFile(second, 'services:\n  cache:\n    image: redis:7\n');
      const config = (expression: string) =>
        `import { tinfra } from ${JSON.stringify(tinfraEntry)};
       import { compose } from ${JSON.stringify(composeEntry)};
       export default ${expression};`;
      await writeFile(
        join(root, 'tinfra.config.ts'),
        config(`tinfra.include(compose(${JSON.stringify(first)}))`),
      );
      expect((await checkProjects({ cwd: root }))[0]?.stale).toEqual(['.tinfra/compose/infra.ts']);
      await expect(readFile(join(root, '.tinfra/compose/infra.ts'))).rejects.toThrow();
      expect((await generateProjects({ cwd: root }))[0]?.files).toEqual([
        '.tinfra/compose/infra.ts',
      ]);
      expect(await checkProjects({ cwd: root })).toEqual([{ project: 'compose', stale: [] }]);
      expect(await checkProjects({ cwd: root, output: 'build' })).toEqual([
        { project: 'compose', stale: ['build/compose/infra.ts'] },
      ]);
      expect(await generateProjects({ cwd: root, output: 'build' })).toEqual([
        { project: 'compose', files: ['build/compose/infra.ts'] },
      ]);
      expect(await checkProjects({ cwd: root, output: 'build' })).toEqual([
        { project: 'compose', stale: [] },
      ]);
      await writeFile(
        join(root, 'tinfra.config.ts'),
        `import { tinfra } from ${JSON.stringify(tinfraEntry)};
       import { compose } from ${JSON.stringify(composeEntry)};
       export default Object.assign(tinfra.include(compose(${JSON.stringify(first)})), {
         output: 'configured',
       });`,
      );
      expect((await checkProjects({ cwd: root }))[0]?.stale).toEqual([
        'configured/compose/infra.ts',
      ]);
      await expect(readFile(join(root, 'configured/compose/infra.ts'))).rejects.toThrow();
      expect((await generateProjects({ cwd: root }))[0]?.files).toEqual([
        'configured/compose/infra.ts',
      ]);
      expect(await checkProjects({ cwd: root })).toEqual([{ project: 'compose', stale: [] }]);
      await rm(join(root, 'build'), { recursive: true, force: true });
      expect((await checkProjects({ cwd: root, output: 'build' }))[0]?.stale).toEqual([
        'build/compose/infra.ts',
      ]);
      expect((await generateProjects({ cwd: root, output: 'build' }))[0]?.files).toEqual([
        'build/compose/infra.ts',
      ]);
      expect(await checkProjects({ cwd: root, output: 'build' })).toEqual([
        { project: 'compose', stale: [] },
      ]);

      await writeFile(
        join(root, 'tinfra.config.ts'),
        config(`tinfra.include(compose([${JSON.stringify(first)}, ${JSON.stringify(second)}]))`),
      );
      await expect(generateProjects({ cwd: root })).rejects.toThrow('explicit name');
      await writeFile(
        join(root, 'tinfra.config.ts'),
        config(
          `tinfra.include(compose([${JSON.stringify(first)}, ${JSON.stringify(second)}], { name: 'stack' }))`,
        ),
      );
      expect(await generateProjects({ cwd: root, output: 'override' })).toEqual([
        { project: 'stack', files: ['override/stack/infra.ts'] },
      ]);
      expect(await checkProjects({ cwd: root, project: 'stack' })).toEqual([
        { project: 'stack', stale: ['.tinfra/stack/infra.ts'] },
      ]);
      expect(await checkProjects({ cwd: root, project: 'stack', output: 'override' })).toEqual([
        { project: 'stack', stale: [] },
      ]);

      const defaultInfra = await readFile(join(root, '.tinfra/compose/infra.ts'), 'utf8');
      const collision = `{ id: 'other', kind: 'test', dependsOn: [],
      plan: async () => ({ outputs: ['.tinfra/compose/infra.ts'], stale: [],
        write: async () => ['.tinfra/compose/infra.ts'] }) }`;
      await writeFile(
        join(root, 'tinfra.config.ts'),
        `import { tinfra } from ${JSON.stringify(tinfraEntry)};
       import { compose } from ${JSON.stringify(composeEntry)};
       export default tinfra.include(compose(${JSON.stringify(first)}))
         .include({ resources: {}, generator: ${collision} });`,
      );
      await expect(generateProjects({ cwd: root })).rejects.toThrow(
        'Set an explicit name in compose(..., { name })',
      );
      expect(await readFile(join(root, '.tinfra/compose/infra.ts'), 'utf8')).toBe(defaultInfra);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

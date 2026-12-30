import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { checkProjects, generateProjects } from 'tinfra/project';

it('does not guess between multiple detected framework targets', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-discover-web-ambiguous-'));
  try {
    mkdirSync(join(cwd, 'app', 'users'), { recursive: true });
    mkdirSync(join(cwd, 'node_modules', 'next'), { recursive: true });
    mkdirSync(join(cwd, 'node_modules', 'react-router'), { recursive: true });
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({
        type: 'module',
        dependencies: { next: '15.5.9', 'react-router': '7.14.2' },
      }),
    );
    writeFileSync(
      join(cwd, 'node_modules', 'next', 'package.json'),
      JSON.stringify({ name: 'next', version: '15.5.9' }),
    );
    writeFileSync(
      join(cwd, 'node_modules', 'react-router', 'package.json'),
      JSON.stringify({ name: 'react-router', version: '7.14.2' }),
    );
    writeFileSync(join(cwd, 'app', 'users', 'page.tsx'), 'export default function Page() {}');
    writeFileSync(join(cwd, 'app', 'routes.ts'), 'export default []');
    const entry = resolve('packages/tinfra/src/index.ts');
    writeFileSync(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; export default tinfra;`,
    );
    await expect(generateProjects({ cwd, type: 'web' })).rejects.toThrow(
      'Ambiguous web targets: next-app-router, react-router-framework',
    );
    expect(existsSync(join(cwd, '.tinfra'))).toBe(false);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it.each([
  { matched: 'next', matchedVersion: '15.5.9', unknown: 'react-router', unknownVersion: '7.14.2' },
  { matched: 'react-router', matchedVersion: '7.14.2', unknown: 'next', unknownVersion: '15.5.9' },
] as const)(
  'does not select $matched while declared $unknown has unknown installed version',
  async ({ matched, matchedVersion, unknown, unknownVersion }) => {
    const cwd = mkdtempSync(join(tmpdir(), 'tinfra-discover-web-unverified-'));
    try {
      mkdirSync(join(cwd, 'app'), { recursive: true });
      mkdirSync(join(cwd, 'node_modules', matched), { recursive: true });
      writeFileSync(join(cwd, 'app', 'page.tsx'), 'export default function Page() {}');
      writeFileSync(join(cwd, 'app', 'routes.ts'), 'export default []');
      const manifest = (dependencies: Record<string, string>) =>
        writeFileSync(join(cwd, 'package.json'), JSON.stringify({ type: 'module', dependencies }));
      manifest({ [matched]: matchedVersion, [unknown]: unknownVersion });
      writeFileSync(
        join(cwd, 'node_modules', matched, 'package.json'),
        JSON.stringify({ name: matched, version: matchedVersion }),
      );
      const entry = resolve('packages/tinfra/src/index.ts');
      writeFileSync(
        join(cwd, 'tinfra.config.ts'),
        `import { tinfra } from ${JSON.stringify(entry)}; export default tinfra;`,
      );
      for (const action of [generateProjects, checkProjects]) {
        await expect(action({ cwd, type: 'web' })).rejects.toThrow(
          `${unknown} requires verified version ${unknownVersion}${unknown === 'react-router' ? ' or 8.4.0' : ''}; installed version is unknown`,
        );
      }
      expect(existsSync(join(cwd, '.tinfra'))).toBe(false);
      mkdirSync(join(cwd, 'node_modules', unknown), { recursive: true });
      writeFileSync(
        join(cwd, 'node_modules', unknown, 'package.json'),
        JSON.stringify({ name: unknown, version: '0.0.0' }),
      );
      expect(await generateProjects({ cwd, type: 'web' })).toMatchObject([
        { project: 'web-discovery' },
      ]);
      manifest({ [matched]: matchedVersion });
      writeFileSync(
        join(cwd, 'node_modules', unknown, 'package.json'),
        JSON.stringify({ name: unknown, version: unknownVersion }),
      );
      expect(await generateProjects({ cwd, type: 'web' })).toMatchObject([
        { project: 'web-discovery' },
      ]);
    } finally {
      rmSync(cwd, { force: true, recursive: true });
    }
  },
);

it('does not infer targets from installed but undeclared frameworks', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-discover-web-undeclared-'));
  try {
    mkdirSync(join(cwd, 'node_modules', 'next'), { recursive: true });
    writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
    writeFileSync(
      join(cwd, 'node_modules', 'next', 'package.json'),
      JSON.stringify({ name: 'next', version: '15.5.9' }),
    );
    const entry = resolve('packages/tinfra/src/index.ts');
    writeFileSync(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; export default tinfra;`,
    );
    expect(await generateProjects({ cwd })).toEqual([]);
    await expect(generateProjects({ cwd, type: 'web' })).rejects.toThrow(
      'No supported web target found',
    );
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach } from 'vitest';
import {
  defineComponent,
  localFiles,
  type Component,
  type ComponentDeclaration,
  type ComponentSource,
} from '../../../src/infrastructure/components';

const created: string[] = [];

afterEach(async () => {
  for (const directory of created.splice(0)) await rm(directory, { recursive: true, force: true });
});

export const sources: Record<string, string> = {
  'index.js':
    "import { join } from 'node:path';\nimport './lib/b.js';\nexport const x = join('a');\n",
  'lib/b.js': "export const b = import('../index.js');\n",
  LICENSE: 'MIT text\n',
};

export const declaration: ComponentDeclaration = {
  version: '1.0.0',
  license: 'MIT',
  notices: ['LICENSE'],
  files: Object.keys(sources),
  entry: 'index.js',
};

export async function write(root: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

export async function project(files: Record<string, string> = sources) {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-component-'));
  created.push(cwd);
  await write(cwd, files);
  return cwd;
}

export function component(
  manifest: Partial<ComponentDeclaration> = {},
  source: ComponentSource = localFiles(),
): Component {
  return defineComponent({ id: 'demo', source, manifest: { ...declaration, ...manifest } });
}

export const output = (cwd: string, ...path: string[]) =>
  join(cwd, '.tinfra', 'components', ...path);

export const text = (path: string) => readFile(path, 'utf8');

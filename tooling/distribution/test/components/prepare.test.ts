import { expect, it } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { components } from 'tinfra/project';
import { compile, prepareRelease } from '../../src/components';
import { inTemporary, writeComponent } from './fixture';

/** A locked component whose one file the recipe builds from `source.txt`. */
async function locked(directory: string, notices: readonly string[]): Promise<void> {
  await writeComponent(
    directory,
    `await Bun.write('build/engine.txt', await Bun.file('source.txt').text());`,
  );
  await Bun.write(join(directory, 'source.txt'), 'engine');
  await Bun.write(join(directory, 'LICENSE'), 'MIT License');
  const declaration = {
    version: '1.2.3',
    license: 'MIT',
    notices,
    files: ['LICENSE', { path: 'engine.txt', from: 'build/engine.txt' }],
  };
  await Bun.write(
    join(directory, 'components.mjs'),
    `import { componentSources } from ${JSON.stringify(import.meta.resolve('tinfra/adapters'))};
export default { id: 'engine', source: componentSources.local(), manifest: ${JSON.stringify(declaration)} };`,
  );
}

async function lock(directory: string): Promise<void> {
  await compile(directory);
  const declared = await components.load({ file: 'components.mjs', cwd: directory });
  await components.lock({ components: declared, cwd: directory });
}

it('writes exactly the archive and descriptor of a locked component', () =>
  inTemporary(async (temporary) => {
    const directory = join(temporary, 'component');
    const out = join(temporary, 'out');
    await locked(directory, ['LICENSE']);
    await lock(directory);
    await prepareRelease(directory, out);
    expect((await readdir(out)).toSorted()).toEqual(['engine-1.2.3.json', 'engine-1.2.3.tgz']);
    await expect(prepareRelease(directory, out)).rejects.toThrow('is not empty');
  }));

it('rejects a rebuild that differs from components.lock', () =>
  inTemporary(async (temporary) => {
    const directory = join(temporary, 'component');
    const out = join(temporary, 'out');
    await locked(directory, ['LICENSE']);
    await lock(directory);
    await Bun.write(join(directory, 'source.txt'), 'edited');
    await expect(prepareRelease(directory, out)).rejects.toThrow(
      'Input differs from components.lock',
    );
    expect(await readdir(out)).toEqual([]);
  }));

it('rejects a component without a notice', () =>
  inTemporary(async (temporary) => {
    const directory = join(temporary, 'component');
    await locked(directory, []);
    await expect(prepareRelease(directory, join(temporary, 'out'))).rejects.toThrow(
      'Missing notice',
    );
  }));

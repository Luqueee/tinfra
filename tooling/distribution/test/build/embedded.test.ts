import { $ } from 'bun';
import { expect, it } from 'bun:test';
import { stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { collectEmbedded } from '../../src/build';
import { createTempDirectory } from '../../src/process';

type Declared = { id: string; kind: string; path: string };

const emptyWasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const assets: Declared[] = [
  { id: 'greeting', kind: 'text', path: 'files/greeting.txt' },
  { id: 'settings', kind: 'json', path: 'files/settings.json' },
  { id: 'blob', kind: 'binary', path: 'files/blob.bin' },
  { id: 'module', kind: 'wasm', path: 'files/module.wasm' },
];

async function workspace(run: (root: string) => Promise<void>): Promise<void> {
  const temp = await createTempDirectory('tinfra-embedded-');
  try {
    const root = join(temp, 'package');
    await Bun.write(join(temp, 'outside.txt'), 'outside');
    await Bun.write(join(root, 'files/greeting.txt'), 'hello');
    await Bun.write(join(root, 'files/settings.json'), '{"on":true}');
    await Bun.write(join(root, 'files/blob.bin'), new Uint8Array([0, 255]));
    await Bun.write(join(root, 'files/module.wasm'), emptyWasm);
    await Bun.write(join(root, 'files/invalid'), new Uint8Array([0xff, 0xfe, 0xfd]));
    await Bun.write(join(root, 'files/broken.json'), '{');
    await $`ln -s ../../outside.txt ${join(root, 'files/escape.txt')}`.quiet();
    await declare(root, assets);
    await run(root);
  } finally {
    await $`rm -rf ${temp}`.quiet();
  }
}

const declare = (root: string, list: unknown) =>
  Bun.write(join(root, 'embedded.json'), JSON.stringify({ assets: list }));

const outputs = async (root: string) =>
  (
    await Array.fromAsync(new Bun.Glob('**/*').scan({ cwd: join(root, 'dist'), dot: true }))
  ).toSorted();

const past = new Date('2001-01-01T00:00:00Z');
const age = async (root: string) => {
  for (const file of await outputs(root)) await utimes(join(root, 'dist', file), past, past);
};
const rewritten = async (root: string) => {
  const found = [];
  for (const file of await outputs(root))
    if ((await stat(join(root, 'dist', file))).mtimeMs !== past.getTime()) found.push(file);
  return found;
};

it('emits the same manifest, ordered by id, whatever the declaration order', () =>
  workspace(async (root) => {
    const manifest = Bun.file(join(root, 'dist/embedded/manifest.json'));
    await collectEmbedded(root);
    const first = await manifest.text();
    await declare(root, assets.toReversed());
    await collectEmbedded(root);
    expect(await manifest.text()).toBe(first);
    expect(first.endsWith('}\n')).toBe(true);
    expect(JSON.parse(first).assets.map((item: Declared) => item.id)).toEqual([
      'blob',
      'greeting',
      'module',
      'settings',
    ]);
    expect(JSON.parse(first).assets[1]).toEqual({
      id: 'greeting',
      kind: 'text',
      file: 'assets/greeting',
      size: 5,
      sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    });
    expect(await Bun.file(join(root, 'dist/embedded/assets/blob')).bytes()).toEqual(
      new Uint8Array([0, 255]),
    );
  }));

it('rewrites nothing when nothing changed', () =>
  workspace(async (root) => {
    await collectEmbedded(root);
    await age(root);
    await collectEmbedded(root);
    expect(await rewritten(root)).toEqual([]);
  }));

it('follows modified, added and removed declarations, leaving no obsolete file', () =>
  workspace(async (root) => {
    await collectEmbedded(root);
    await age(root);
    await Bun.write(join(root, 'dist/embedded/stray'), 'stray');
    await Bun.write(join(root, 'files/greeting.txt'), 'howdy');
    await declare(root, [
      assets[0],
      assets[1],
      { id: 'extra', kind: 'binary', path: 'files/blob.bin' },
    ]);
    await collectEmbedded(root);
    expect(await outputs(root)).toEqual([
      'embedded/assets/extra',
      'embedded/assets/greeting',
      'embedded/assets/settings',
      'embedded/manifest.json',
    ]);
    expect(await rewritten(root)).toEqual([
      'embedded/assets/extra',
      'embedded/assets/greeting',
      'embedded/manifest.json',
    ]);
    expect(await Bun.file(join(root, 'dist/embedded/assets/greeting')).text()).toBe('howdy');
  }));

it.each(['removed declarations file', 'empty list'])('drops dist/embedded on a %s', (event) =>
  workspace(async (root) => {
    await Bun.write(join(root, 'dist/index.js'), '');
    await collectEmbedded(root);
    if (event === 'empty list') await declare(root, []);
    else await Bun.file(join(root, 'embedded.json')).delete();
    await collectEmbedded(root);
    expect(await $`ls ${join(root, 'dist')}`.text()).toBe('index.js\n');
  }),
);

const invalid = (id: string, kind: string, path: string) => [{ id, kind, path }];
it.each([
  ['duplicate id', invalid('greeting', 'binary', 'files/blob.bin')],
  ['malformed id', invalid('Bad_Id', 'text', 'files/greeting.txt')],
  ['unknown kind', invalid('other', 'yaml', 'files/greeting.txt')],
  ['unknown key', [{ id: 'other', kind: 'text', path: 'files/greeting.txt', mode: 'x' }]],
  ['missing file', invalid('other', 'text', 'files/absent.txt')],
  ['directory', invalid('other', 'binary', 'files')],
  ['absolute path', invalid('other', 'binary', '/etc/hostname')],
  ['parent segment', invalid('other', 'binary', 'files/../files/blob.bin')],
  ['backslash', invalid('other', 'binary', 'files\\blob.bin')],
  ['escaping symlink', invalid('other', 'text', 'files/escape.txt')],
  ['text that is not UTF-8', invalid('other', 'text', 'files/invalid')],
  ['JSON that is not UTF-8', invalid('other', 'json', 'files/invalid')],
  ['unparsable JSON', invalid('other', 'json', 'files/broken.json')],
  ['invalid WebAssembly', invalid('other', 'wasm', 'files/greeting.txt')],
])('rejects a %s, naming it, without touching the output', (_, added) =>
  workspace(async (root) => {
    const [{ id, path } = { id: '', path: '' }] = added;
    await declare(root, [...assets, ...added]);
    const error = await collectEmbedded(root).then(
      () => '',
      (cause) => String(cause),
    );
    expect(error).toContain(JSON.stringify(id));
    expect(error).toContain(JSON.stringify(path));
    expect(await Bun.file(join(root, 'dist/embedded/assets/blob')).exists()).toBe(false);

    await declare(root, assets);
    await collectEmbedded(root);
    await age(root);
    await Bun.write(join(root, 'files/greeting.txt'), 'howdy');
    await declare(root, [...assets, ...added]);
    await expect(collectEmbedded(root)).rejects.toThrow();
    expect(await rewritten(root)).toEqual([]);
  }),
);

it('collects an optional asset only when its file exists', () =>
  workspace(async (root) => {
    const extra = { id: 'extra', kind: 'text', path: 'files/extra.txt', optional: true };
    await declare(root, [assets[0], extra]);
    await collectEmbedded(root);
    expect(await outputs(root)).toEqual(['embedded/assets/greeting', 'embedded/manifest.json']);
    await Bun.write(join(root, 'files/extra.txt'), 'more');
    await collectEmbedded(root);
    expect(await Bun.file(join(root, 'dist/embedded/assets/extra')).text()).toBe('more');
    await Bun.file(join(root, 'files/extra.txt')).delete();
    await declare(root, [extra]);
    await collectEmbedded(root);
    expect(await Bun.file(join(root, 'dist/embedded')).exists()).toBe(false);
    expect(await $`ls ${join(root, 'dist')}`.text()).toBe('');
  }));

it.each([
  ['invalid content', { kind: 'json', path: 'files/broken.json', optional: true }],
  ['escaping symlink', { kind: 'text', path: 'files/escape.txt', optional: true }],
  ['non-boolean flag', { kind: 'text', path: 'files/absent.txt', optional: 'yes' }],
  ['missing file marked required', { kind: 'text', path: 'files/absent.txt', optional: false }],
])('still rejects an optional asset with %s', (_, added) =>
  workspace(async (root) => {
    await declare(root, [{ id: 'other', ...added }]);
    await expect(collectEmbedded(root)).rejects.toThrow('"other"');
  }),
);

it('rejects unknown top-level keys', () =>
  workspace(async (root) => {
    await Bun.write(join(root, 'embedded.json'), JSON.stringify({ assets: [], version: 1 }));
    await expect(collectEmbedded(root)).rejects.toThrow('expected exactly');
  }));

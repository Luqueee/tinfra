import { readdir, readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { readPacked } from '../../../src/infrastructure/components/format/archive';
import { components } from '../../../src/infrastructure/components';
import { component, output, project, sources, text, write } from './fixture';

async function packed(manifest: Parameters<typeof component>[0] = {}, files = sources) {
  const cwd = await project(files);
  const options = { cwd, components: [component(manifest)] };
  await components.lock(options);
  await components.build(options);
  const [result] = await components.pack(options);
  if (!result) throw new Error('nothing packed');
  return { cwd, options, result };
}

describe('component reproducibility', () => {
  it('gives byte-identical manifest and archive in different directories', async () => {
    const first = await packed();
    const second = await packed();
    expect(await readFile(second.result.archive)).toEqual(await readFile(first.result.archive));
    expect(await text(second.result.descriptor)).toBe(await text(first.result.descriptor));
    expect(await text(output(second.cwd, 'demo', 'manifest.json'))).toBe(
      await text(output(first.cwd, 'demo', 'manifest.json')),
    );
    expect(await text(output(first.cwd, '.gitignore'))).toBe('*\n');
    await expect(components.verify(first.options)).resolves.toMatchObject([{ files: 3 }]);
    const read = await readPacked(first.result.descriptor, new AbortController().signal);
    expect([...read.files.keys()]).toEqual(['LICENSE', 'index.js', 'lib/b.js']);
    expect(Buffer.from(read.files.get('lib/b.js') ?? []).toString()).toBe(sources['lib/b.js']);
  });

  it('has a fixed identity', async () => {
    const { result } = await packed();
    // sha256 of "tinfra-component-v1\n" + the canonical JSON of these three files.
    expect(result.identity).toBe(
      '76c446a72a468843f2c4950bb77051dd3971912362136e22350afe576bd9a601',
    );
  });

  it('ties identity to paths, bytes, package versions and target only', async () => {
    const base = (await packed()).result.identity;
    const same = [
      await packed({ version: '2.0.0', license: 'Apache-2.0' }),
      await packed(
        { files: ['LICENSE', 'lib/b.js', { path: 'index.js', from: 'other.js' }] },
        {
          ...sources,
          'other.js': sources['index.js'] ?? '',
        },
      ),
    ];
    for (const other of same) expect(other.result.identity).toBe(base);
    const dependency = { name: 'a', version: '1.0.0', license: 'MIT', notices: [] };
    const changed = [
      await packed({}, { ...sources, LICENSE: 'MIT texT\n' }),
      await packed({
        files: [...Object.keys(sources).slice(0, 2), { path: 'NOTICE', from: 'LICENSE' }],
        notices: ['NOTICE'],
      }),
      await packed({ packages: [dependency] }),
      await packed({ packages: [{ ...dependency, version: '1.0.1' }] }),
      await packed({ target: 'linux-x64' }),
    ];
    const identities = changed.map((other) => other.result.identity);
    expect(new Set([base, ...identities]).size).toBe(changed.length + 1);
  });

  it('keeps other lock entries and reports changes', async () => {
    const { cwd, options } = await packed();
    const other = { ...component(), id: 'other' };
    await components.lock({ cwd, components: [other] });
    await expect(components.lock(options)).resolves.toMatchObject([{ changed: false }]);
    await write(cwd, { LICENSE: 'new\n' });
    await expect(components.lock(options)).resolves.toMatchObject([{ changed: true }]);
    expect(await text(`${cwd}/components.lock`)).toContain('"other"');
    expect(await readdir(output(cwd))).toEqual(
      expect.arrayContaining(['demo-1.0.0.tgz', 'demo-1.0.0.json']),
    );
  });
});

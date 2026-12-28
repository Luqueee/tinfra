import { expect, it } from 'bun:test';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { publishRelease, releaseBase } from '../../src/components';
import { inTemporary } from './fixture';
import { memoryHost } from './memory-host';

const tag = 'components-engine-v1.0.0';
const sourceSha = 'a'.repeat(40);

/** What `prepareRelease` writes; publishing never opens the archive. */
async function prepared(directory: string, content = 'archive bytes') {
  const bytes = Buffer.from(content);
  const archive = {
    file: 'engine-1.0.0.tgz',
    size: bytes.length,
    sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
  };
  const manifest = { id: 'engine', componentVersion: '1.0.0' };
  await Bun.write(join(directory, archive.file), bytes);
  await Bun.write(join(directory, 'engine-1.0.0.json'), JSON.stringify({ manifest, archive }));
  return { directory, sourceSha };
}

it('publishes both files once, and accepts the same bytes again', () =>
  inTemporary(async (directory) => {
    const release = await prepared(directory);
    const { host, releases, calls } = memoryHost();
    expect(await publishRelease(release, host)).toEqual({ tag, published: true });
    expect(releases.get(tag)).toMatchObject({ draft: false, immutable: true });
    expect([...(releases.get(tag)?.assets.keys() ?? [])].toSorted()).toEqual([
      'engine-1.0.0.json',
      'engine-1.0.0.tgz',
    ]);
    calls.length = 0;
    expect(await publishRelease(release, host)).toEqual({ tag, published: false });
    expect(calls).toEqual([]);
  }));

it('never changes a published version', () =>
  inTemporary(async (directory) => {
    const { host, releases, calls } = memoryHost();
    await publishRelease(await prepared(directory), host);
    calls.length = 0;
    await expect(publishRelease(await prepared(directory, 'other'), host)).rejects.toThrow(
      'release a new version',
    );
    expect(calls).toEqual([]);
    const kept = releases.get(tag)?.assets.get('engine-1.0.0.tgz');
    expect(Buffer.from(kept ?? []).toString()).toBe('archive bytes');
  }));

it('starts again after an interrupted upload', () =>
  inTemporary(async (directory) => {
    const release = await prepared(directory);
    const { host, releases, faults } = memoryHost();
    faults.interrupt = true;
    await expect(publishRelease(release, host)).rejects.toThrow('connection lost');
    expect(releases.get(tag)).toMatchObject({ draft: true });
    expect(releases.get(tag)?.assets.size).toBe(1);
    faults.interrupt = false;
    expect(await publishRelease(release, host)).toEqual({ tag, published: true });
    expect(releases.get(tag)?.assets.size).toBe(2);
  }));

it('does not publish an upload that arrived changed', () =>
  inTemporary(async (directory) => {
    const release = await prepared(directory);
    const { host, releases, faults } = memoryHost();
    faults.corrupt = true;
    await expect(publishRelease(release, host)).rejects.toThrow('arrived changed');
    expect(releases.get(tag)).toMatchObject({ draft: true });
  }));

it('refuses a tag that has no release', () =>
  inTemporary(async (directory) => {
    const { host, tags, calls } = memoryHost();
    tags.add(tag);
    await expect(publishRelease(await prepared(directory), host)).rejects.toThrow(
      'exists without a published release',
    );
    expect(calls).toEqual([]);
  }));

it('fails while the repository does not make releases immutable, also on a rerun', () =>
  inTemporary(async (directory) => {
    const release = await prepared(directory);
    const { host, faults } = memoryHost();
    faults.mutable = true;
    await expect(publishRelease(release, host)).rejects.toThrow('immutable releases');
    await expect(publishRelease(release, host)).rejects.toThrow('immutable releases');
  }));

it('refuses an archive that does not match its descriptor', () =>
  inTemporary(async (directory) => {
    const release = await prepared(directory);
    await Bun.write(join(directory, 'engine-1.0.0.tgz'), 'ARCHIVE BYTES');
    const { host, calls } = memoryHost();
    await expect(publishRelease(release, host)).rejects.toThrow('does not match its descriptor');
    expect(calls).toEqual([]);
  }));

it('runs the publishing command with nothing installed', () =>
  inTemporary(async (directory) => {
    const source = join(import.meta.dir, '../../src');
    for (const module of ['components', 'process'])
      await cp(join(source, module), join(directory, module), { recursive: true });
    const result = Bun.spawnSync(
      [
        process.execPath,
        '--no-install',
        join(directory, 'components/cli.ts'),
        'publish',
        directory,
        sourceSha,
      ],
      { env: { GITHUB_REPOSITORY: 'owner/name' }, stderr: 'pipe' },
    );
    expect(result.stderr.toString()).toContain('must hold exactly');
  }));

it('derives the download base from the repository of the tinfra package', () =>
  inTemporary(async (directory) => {
    const repository = { url: 'git+https://github.com/someone/project.git' };
    await Bun.write(
      join(directory, 'packages/tinfra/package.json'),
      JSON.stringify({ repository }),
    );
    expect(await releaseBase(directory)).toBe(
      'https://github.com/someone/project/releases/download/',
    );
  }));

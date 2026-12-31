import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runComponentSourceConformance } from '../../../../src/infrastructure/components';
import { npmRegistry, npmSource } from '../../../../src/infrastructure/components/sources/npm';
import { context, read, send, serve, shown } from './server';
import { integrityOf, tgz } from './tarball';

const long = `dist/${'deep/'.repeat(30)}file.js`;
const tarballs: Record<string, Buffer> = {
  '/@scope/pkg/-/pkg-1.2.3.tgz': tgz([
    { name: 'package/', type: '5' },
    { name: 'package/index.js', data: 'one' },
    { name: 'package/other.js', data: 'two' },
    { name: 'package/link.js', type: '2' },
    { name: 'package/hard.js', type: '1' },
    { name: '././@LongLink', type: 'L', data: `package/${long}\0` },
    { name: 'package/cut', data: 'long' },
    { name: 'PaxHeader', type: 'x', data: '23 path=package/pax.js\n' },
    { name: 'package/cut', data: 'pax' },
  ]),
  '/twice/-/twice-1.0.0.tgz': tgz([
    { name: 'package/a', data: '1' },
    { name: 'package/a', data: '2' },
  ]),
  '/bomb/-/bomb-1.0.0.tgz': tgz([{ name: 'package/a', data: '0'.repeat(100_000) }]),
  '/plain/-/plain-1.0.0.tgz': Buffer.from('not gzip at all'),
};
const integrity = Object.fromEntries(
  Object.entries(tarballs).map(([path, bytes]) => {
    const [, name = '', version = ''] = /^\/(.+)\/-\/.+-(\d[\d.]*)\.tgz$/.exec(path) ?? [];
    return [`${name}@${version}`, integrityOf(bytes)];
  }),
);
let server: Awaited<ReturnType<typeof serve>>;

beforeAll(async () => {
  server = await serve((path, response) => {
    const bytes = tarballs[path];
    return bytes ? send(response, 200, bytes) : send(response, 404);
  });
});
afterAll(() => server.close());

const registry = () => npmRegistry({ integrity, registry: server.origin });
const artifact = { name: '@scope/pkg@1.2.3/index.js' };
const file = async (source: ReturnType<typeof registry>, name: string, on = context()) =>
  String(await read(await source.fetch({ name }, on)));

describe('npmRegistry', () => {
  it('passes the source conformance', async () => {
    const options = {
      artifact,
      bytes: Buffer.from('one'),
      missing: { name: '@scope/pkg@1.2.3/none.js' },
    };
    for (const check of runComponentSourceConformance(registry(), options)) await check.run();
  });

  it('downloads one tarball for the files of an operation, whoever stops reading', async () => {
    const source = registry();
    const operation = context();
    const before = server.seen.length;
    const [cancelled, kept] = await Promise.all([
      source.fetch(artifact, operation),
      source.fetch({ name: '@scope/pkg@1.2.3/other.js' }, operation),
    ]);
    await cancelled.cancel();
    expect(String(await read(kept))).toBe('two');
    expect(await file(source, `@scope/pkg@1.2.3/${long}`, operation)).toBe('long');
    expect(await file(source, '@scope/pkg@1.2.3/pax.js', operation)).toBe('pax');
    expect(server.seen.length - before).toBe(1);
  });

  it('does not let an aborted operation poison another', async () => {
    const source = registry();
    const controller = new AbortController();
    const aborted = file(source, artifact.name, context(controller.signal));
    const other = file(source, artifact.name);
    controller.abort();
    await expect(aborted).rejects.toThrow();
    expect(await other).toBe('one');
  });

  it('serves no link and no duplicate', async () => {
    for (const name of ['link.js', 'hard.js'])
      await expect(file(registry(), `@scope/pkg@1.2.3/${name}`)).rejects.toThrow('Links');
    await expect(file(registry(), 'twice@1.0.0/a')).rejects.toThrow('duplicate');
  });

  it('checks the integrity before decompressing', async () => {
    const source = npmRegistry({
      integrity: { 'plain@1.0.0': integrityOf(Buffer.from('other')) },
      registry: server.origin,
    });
    await expect(file(source, 'plain@1.0.0/a')).rejects.toThrow('pinned integrity');
    await expect(file(registry(), 'plain@1.0.0/a')).rejects.toThrow('Malformed');
  });

  it('bounds the download and the expansion', async () => {
    const options = { integrity, registry: server.origin };
    const bomb = npmSource(options, { tarballBytes: 1024 ** 2, expandedBytes: 4096 });
    await expect(file(bomb, 'bomb@1.0.0/a')).rejects.toMatchObject({ code: 'limit_exceeded' });
    const small = npmSource(options, { tarballBytes: 16, expandedBytes: 1024 ** 2 });
    await expect(file(small, 'bomb@1.0.0/a')).rejects.toMatchObject({ code: 'limit_exceeded' });
  });

  it('requires a pinned integrity and an exact version', async () => {
    const before = server.seen.length;
    await expect(file(registry(), 'twice@1.0.1/a')).rejects.toThrow('No sha512 integrity');
    for (const name of ['twice@^1.0.0/a', 'twice@latest/a', 'twice/a', '+esm'])
      await expect(file(registry(), name), name).rejects.toThrow('exact version');
    expect(server.seen).toHaveLength(before);
  });

  it('sends its headers to the registry and keeps them out of errors', async () => {
    const source = npmRegistry({
      integrity: { 'gone@1.0.0': integrityOf(Buffer.from('gone')) },
      registry: server.origin,
      headers: { authorization: 'Bearer top-secret' },
    });
    const error = await shown(file(source, 'gone@1.0.0/a'));
    expect(error).toContain('answered 404');
    expect(error).not.toContain('top-secret');
    expect(server.seen.at(-1)?.headers.authorization).toBe('Bearer top-secret');
  });
});

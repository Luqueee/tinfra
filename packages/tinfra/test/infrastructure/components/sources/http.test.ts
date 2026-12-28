import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runComponentSourceConformance } from '../../../../src/infrastructure/components';
import { httpArtifacts, httpSource } from '../../../../src/infrastructure/components/sources/http';
import { context, read, redirect, send, serve, shown } from './server';

const bytes = Buffer.alloc(200_000, 7);
let base: Awaited<ReturnType<typeof serve>>;
let other: Awaited<ReturnType<typeof serve>>;

beforeAll(async () => {
  other = await serve((_, response) => send(response, 200, 'elsewhere'));
  base = await serve((path, response) => {
    if (path === '/files/data.bin') return send(response, 200, bytes);
    if (path === '/files/moved') return redirect(response, '/files/data.bin');
    if (path === '/files/away') return redirect(response, `${other.origin}/x`);
    if (path === '/files/loop') return redirect(response, '/files/loop');
    if (path === '/files/stall') return void response.writeHead(200).write('start');
    return send(response, 404, 'body-secret');
  });
});
afterAll(async () => {
  await base.close();
  await other.close();
});

const headers = { authorization: 'Bearer top-secret' };
const fetched = async (source: ReturnType<typeof httpArtifacts>, name: string) =>
  read(await source.fetch({ name }, context()));

describe('httpArtifacts', () => {
  it('passes the source conformance', async () => {
    const source = httpArtifacts(`${base.origin}/files`);
    const options = { artifact: { name: 'data.bin' }, missing: { name: 'none' }, bytes };
    for (const check of runComponentSourceConformance(source, options)) await check.run();
  });

  it('follows a redirect on its own origin with the headers', async () => {
    const source = httpArtifacts(`${base.origin}/files/`, { headers });
    expect(await fetched(source, 'moved')).toEqual(bytes);
    expect(base.seen.at(-1)?.headers).toMatchObject({
      authorization: headers.authorization,
      'accept-encoding': 'identity',
    });
  });

  it('refuses a redirect to an unauthorised origin without requesting it', async () => {
    const source = httpArtifacts(`${base.origin}/files`, { headers });
    const before = other.seen.length;
    expect(await shown(fetched(source, 'away'))).toContain('unauthorised origin');
    expect(other.seen).toHaveLength(before);
  });

  it('follows an authorised origin without forwarding headers', async () => {
    const source = httpArtifacts(`${base.origin}/files`, { headers, redirects: [other.origin] });
    expect(String(await fetched(source, 'away'))).toBe('elsewhere');
    expect(other.seen.at(-1)?.headers.authorization).toBeUndefined();
  });

  it('bounds redirects', async () => {
    const source = httpArtifacts(`${base.origin}/files`);
    expect(await shown(fetched(source, 'loop'))).toContain('Too many redirects');
  });

  it('fails when the server stops sending', async () => {
    const source = httpSource(`${base.origin}/files`, {}, { stallMs: 100, totalMs: 60_000 });
    expect(await shown(fetched(source, 'stall'))).toContain('stopped responding');
  });

  it('never shows headers, credentials, queries or bodies in an error', async () => {
    const attempts = [
      [httpArtifacts(`${base.origin}/files?sig=query-secret`, { headers }), 'none'],
      [httpArtifacts('https://user:url-secret@example.test/'), 'x'],
      [httpArtifacts('http://example.test/?sig=query-secret'), 'x'],
      [httpArtifacts(base.origin, { headers: { bad: 'header-secret\n1' } }), 'x'],
      [httpArtifacts('http://127.0.0.1:1/?sig=query-secret', { headers }), 'x'],
      [httpArtifacts(base.origin), 'x?token=name-secret'],
    ] as const;
    for (const [source, name] of attempts)
      expect(await shown(fetched(source, name))).not.toMatch(/secret/);
  });

  it('rejects names that leave the base and origins that are not https', async () => {
    const source = httpArtifacts(`${base.origin}/files`);
    for (const name of ['../x', '/x', 'a/./b', 'a\\b', 'a%2e%2e', 'a#b', ''])
      await expect(fetched(source, name), name).rejects.toThrow('plain relative path');
    await expect(fetched(httpArtifacts('http://example.test'), 'x')).rejects.toThrow('https');
  });
});

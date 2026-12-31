import { Readable } from 'node:stream';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildWithClient } from '../../../../src/infrastructure/engines/engine-api';
import type { BuildClient } from '../../../../src/infrastructure/engines/engine-api';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function client(lines: readonly object[]) {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-dockerode-'));
  directories.push(dir);
  await writeFile(join(dir, 'Dockerfile'), '');
  const calls: { context: string; src: string[]; options: object }[] = [];
  const fake: BuildClient = {
    async buildImage(context, options) {
      calls.push({ ...context, options });
      return Readable.from([Buffer.from(lines.map((line) => JSON.stringify(line)).join('\n'))]);
    },
  };
  return { dir, calls, fake };
}

const signal = () => new AbortController().signal;

describe('buildWithClient', () => {
  it('sends the files, the tag and the options of the build', async () => {
    const { dir, calls, fake } = await client([{ stream: 'ok\n' }]);
    await buildWithClient(
      fake,
      { context: dir, dockerfile: 'Dockerfile', target: 'prod', args: { A: '1' } },
      'tinfra-build:t',
      { signal: signal() },
    );
    expect(calls[0]).toMatchObject({
      context: dir,
      src: ['Dockerfile'],
      options: {
        t: 'tinfra-build:t',
        dockerfile: 'Dockerfile',
        target: 'prod',
        buildargs: { A: '1' },
        forcerm: true,
      },
    });
  });

  it('fails with the end of the output when the build reports an error', async () => {
    const { dir, fake } = await client([
      { stream: 'Step 2/2 : RUN exit 1\n' },
      { error: 'returned a non-zero code: 1' },
    ]);
    const error = await buildWithClient(fake, { context: dir }, 'tinfra-build:t', {
      signal: signal(),
    }).catch((cause: unknown) => cause);
    expect(String(error)).toContain('RUN exit 1');
    expect(String(error)).toContain('non-zero code');
  });

  it('refuses a Dockerfile outside the context', async () => {
    const { dir, calls, fake } = await client([]);
    await expect(
      buildWithClient(fake, { context: dir, dockerfile: '../Dockerfile' }, 'tinfra-build:t', {
        signal: signal(),
      }),
    ).rejects.toThrow('outside the build context');
    expect(calls).toHaveLength(0);
  });

  it('reports each line of the builder as it arrives, even when a chunk splits a line', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-dockerode-'));
    directories.push(dir);
    await writeFile(join(dir, 'Dockerfile'), '');
    const text = [
      JSON.stringify({ stream: 'Step 1/2 : FROM busybox\n' }),
      JSON.stringify({ stream: 'Step 2/2 : RUN true\n---> done\n' }),
    ].join('\n');
    const fake: BuildClient = {
      buildImage: async () =>
        Readable.from([Buffer.from(text.slice(0, 20)), Buffer.from(text.slice(20))]),
    };
    const lines: string[] = [];
    await buildWithClient(fake, { context: dir }, 'tinfra-build:t', {
      signal: signal(),
      onProgress: (line) => lines.push(line),
    });
    expect(lines).toEqual(['Step 1/2 : FROM busybox', 'Step 2/2 : RUN true', '---> done']);
  });
});

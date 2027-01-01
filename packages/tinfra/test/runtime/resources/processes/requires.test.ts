import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tinfra, TinfraError } from '../../../../src';
import { service } from '../../../../src/runtime/resources/processes';
import { missingBinaries } from '../../../../src/runtime/resources';
import type { ServiceOptions } from '../../../../src/runtime/resources/processes';

let dir = '';
let bin = '';
let empty = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tinfra-requires-'));
  bin = join(dir, 'bin');
  empty = join(dir, 'empty');
  await mkdir(bin);
  await mkdir(empty);
  await writeFile(join(bin, 'mp3val'), '#!/bin/sh\n');
  await chmod(join(bin, 'mp3val'), 0o755);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const marker = () => join(dir, 'started');
const api = (options: Omit<ServiceOptions, 'command' | 'ready' | 'listen' | 'endpoints'>) =>
  service({
    command: [
      process.execPath,
      '-e',
      `require('fs').writeFileSync(${JSON.stringify(marker())},'')`,
    ],
    ready: { type: 'started' as const, settleMs: 10 },
    ...options,
  });

const inDir = (name: string) => api({ cwd: dir, env: { PATH: empty }, requires: [{ bin: name }] });

describe('requires', () => {
  it('passes when every executable is on the PATH of the service', () => {
    const resource = api({
      env: { PATH: bin },
      requires: [{ bin: 'mp3val', hint: 'build it' }],
    });
    expect(missingBinaries({ api: resource })).toEqual([]);
  });

  it('reports the service and the hint of a missing executable', () => {
    const resource = api({
      env: { PATH: bin },
      requires: [{ bin: 'nothing-like-this', hint: 'node scripts/build.ts nothing' }],
    });
    expect(missingBinaries({ api: resource })).toEqual([
      { binding: 'api', bin: 'nothing-like-this', hint: 'node scripts/build.ts nothing' },
    ]);
  });

  it('reports every missing executable of every service at once', async () => {
    const one = api({
      env: { PATH: bin },
      requires: [{ bin: 'mp3val' }, { bin: 'g++-nope', hint: 'apt install g++' }],
    });
    const two = api({ env: { PATH: bin }, requires: [{ bin: 'other-nope' }] });
    const error = await tinfra
      .bind('one', one)
      .bind('two', two)
      .runtime.host(undefined, { preload: ['one', 'two'] })
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(TinfraError);
    expect(error).toMatchObject({
      code: 'missing_binary',
      message:
        'Missing executables:\none needs `g++-nope` in PATH → apt install g++\ntwo needs `other-nope` in PATH',
    });
  });

  it('prefers the env.PATH of the service over the process PATH', () => {
    // `node` is on the process PATH, `mp3val` only in `bin`.
    const own = api({ env: { PATH: empty }, requires: [{ bin: 'node' }] });
    expect(missingBinaries({ api: own }).map(({ bin: name }) => name)).toEqual(['node']);
    const inherited = api({ requires: [{ bin: 'node' }, { bin: 'mp3val' }] });
    const original = process.env['PATH'];
    process.env['PATH'] = [original, bin].join(delimiter);
    try {
      expect(missingBinaries({ api: inherited })).toEqual([]);
    } finally {
      process.env['PATH'] = original;
    }
  });

  it('checks a bin with a path separator as a path, relative to the service cwd', () => {
    expect(missingBinaries({ api: inDir(join(bin, 'mp3val')) })).toEqual([]);
    expect(missingBinaries({ api: inDir('./bin/mp3val') })).toEqual([]);
    expect(missingBinaries({ api: inDir('./bin') })).toHaveLength(1); // a directory
    expect(missingBinaries({ api: inDir('./bin/absent') })).toHaveLength(1);
  });

  it('starts nothing when a requirement fails', async () => {
    const acquired: string[] = [];
    const db = {
      kind: 'probe',
      config: {},
      inputs: {},
      provider: {
        kind: 'probe',
        ownership: 'owned' as const,
        outputs: ['url'],
        acquire: async () => {
          acquired.push('db');
          return { outputs: { url: 'x' }, ready: async () => {}, release: async () => {} };
        },
      },
    };
    const project = tinfra
      .bind('db', db)
      .bind('api', api({ env: { PATH: empty }, requires: [{ bin: 'mp3val' }] }));
    await expect(project.runtime.host(undefined, { preload: ['db', 'api'] })).rejects.toMatchObject(
      { code: 'missing_binary' },
    );
    await expect(project.start({ needs: ['db', 'api'] })).rejects.toMatchObject({
      code: 'missing_binary',
    });
    expect(acquired).toEqual([]);
    expect(existsSync(marker())).toBe(false);
  });

  it('inspects only the selected bindings and what they need', () => {
    const project = tinfra
      .bind('one', api({ env: { PATH: empty }, requires: [{ bin: 'a-nope' }] }))
      .bind('two', api({ env: { PATH: empty }, requires: [{ bin: 'b-nope' }] }));
    expect(project.missingBinaries().map(({ binding }) => binding)).toEqual(['one', 'two']);
    expect(project.missingBinaries(['two']).map(({ binding }) => binding)).toEqual(['two']);
  });
});

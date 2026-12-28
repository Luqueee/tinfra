import { spawn } from 'node:child_process';
import { hostname } from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  currentOwner,
  formatOwner,
  isGone,
  parseOwner,
} from '../../../../src/runtime/resources/containers/owner';

describe('owner label', () => {
  it('round-trips, including a start time with spaces and colons', () => {
    const owner = { host: 'build-7', pid: 4242, started: 'Sat Dec  5 20:00:00 2026' };
    expect(parseOwner(formatOwner(owner))).toEqual(owner);
  });

  it('ignores a label it did not write', () => {
    expect(parseOwner('')).toBeUndefined();
    expect(parseOwner('not-an-owner')).toBeUndefined();
    expect(parseOwner('host:abc:started')).toBeUndefined();
  });
});

describe('isGone', () => {
  it('is false for this very process', async () => {
    expect(await isGone(await currentOwner())).toBe(false);
  });

  it('reads the same start time whatever the language and time zone of who checks', async () => {
    const mine = await currentOwner();
    const { LC_ALL, TZ } = process.env;
    try {
      Object.assign(process.env, { LC_ALL: 'es_ES.UTF-8', TZ: 'Asia/Tokyo' });
      expect(await isGone(mine)).toBe(false);
    } finally {
      for (const [name, value] of Object.entries({ LC_ALL, TZ })) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  it('is true for a process that ended', async () => {
    const child = spawn(process.execPath, ['-e', '']);
    const owner = await new Promise<{ pid: number }>((done) => {
      const { pid } = child;
      child.once('close', () => done({ pid: pid ?? 0 }));
    });
    expect(await isGone({ host: hostname(), pid: owner.pid, started: 'x' })).toBe(true);
  });

  it('is true when the pid now belongs to a process that started at another time', async () => {
    const mine = await currentOwner();
    expect(await isGone({ ...mine, started: `${mine.started}-old` })).toBe(true);
  });

  it('never decides for another host or a start time that was not recorded', async () => {
    const mine = await currentOwner();
    expect(await isGone({ ...mine, host: `${mine.host}-other`, pid: 2 ** 22 })).toBe(false);
    expect(await isGone({ ...mine, started: 'unknown' })).toBe(false);
  });
});

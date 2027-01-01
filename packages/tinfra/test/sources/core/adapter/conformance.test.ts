import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { conformance } from '../../../../src/runtime/adapters/groups';
import { defineSourceAdapter, SourceError } from '../../../../src/sources';

type Defect =
  | 'duplicatesOperations'
  | 'shufflesOperations'
  | 'writesIntoTheProject'
  | 'fingerprintsAtRandom'
  | 'ignoresTheInputs'
  | 'ignoresTheSignal'
  | 'acceptsAnything'
  | 'throwsAPlainError';

const lines = (cwd: string, file: string) => readFile(join(cwd, file), 'utf8');

/** One operation per line of the file that the source names. */
function adapter(defect?: Defect) {
  let discoveries = 0;
  return defineSourceAdapter({
    kind: 'lines',
    version: '1',
    decode: (source) => ({
      file:
        typeof source === 'object' && source !== null && 'file' in source
          ? String(source.file)
          : undefined,
    }),
    discover: async ({ file }, { cwd, signal }) => {
      if (defect !== 'ignoresTheSignal') signal.throwIfAborted();
      if (file === undefined && defect !== 'acceptsAnything')
        throw defect === 'throwsAPlainError'
          ? new Error('`file` is required')
          : new SourceError('lines', 'invalid_source', '`file` is required');
      const ids = (await lines(cwd, file ?? 'routes')).trim().split('\n');
      if (defect === 'duplicatesOperations') ids.push(...ids);
      if (defect === 'shufflesOperations' && discoveries++ % 2) ids.reverse();
      if (defect === 'writesIntoTheProject') await writeFile(join(cwd, 'cache'), 'x');
      const operations = ids.map((id) => ({
        id,
        method: 'GET' as const,
        path: `/${id}`,
        parameters: [],
        responses: [{ status: 200 }],
        source: 'root0/routes',
        pointer: `/${id}`,
      }));
      return {
        contract: {
          version: 1 as const,
          protocol: 'http' as const,
          sources: [{ id: 'root0/routes', sha256: '0'.repeat(64) }],
          schemas: [],
          operations,
        },
        diagnostics: [],
      };
    },
    fingerprint: async ({ file }, { cwd }) => {
      if (defect === 'fingerprintsAtRandom') return String(Math.random());
      if (defect === 'ignoresTheInputs' || file === undefined) return 'same';
      return createHash('sha256')
        .update(await lines(cwd, file))
        .digest('hex');
    },
  });
}

const supported = async (cwd: string) => {
  await writeFile(join(cwd, 'routes'), 'first\nsecond\n');
  return { kind: 'lines', file: 'routes' };
};

const checks = (defect?: Defect) =>
  conformance.source({
    adapter: adapter(defect),
    supported,
    changes: {
      'an added route': (cwd) => writeFile(join(cwd, 'routes'), 'first\nsecond\nthird\n'),
    },
    unsupported: {
      'a source without a file': async (cwd) => {
        await supported(cwd);
        return { kind: 'lines' };
      },
    },
  });

async function broken(defect?: Defect) {
  const failed: string[] = [];
  for (const check of checks(defect)) await check.run().catch(() => failed.push(check.name));
  return failed;
}

it('accepts an adapter that keeps the port', async () => {
  expect(await broken()).toEqual([]);
});

it.each<[Defect, string]>([
  ['duplicatesOperations', 'discovers a contract that Tinfra can emit'],
  ['shufflesOperations', 'discovers the same contract from the same inputs'],
  ['writesIntoTheProject', 'writes nothing in the project'],
  ['fingerprintsAtRandom', 'keeps its fingerprint while nothing changes'],
  ['ignoresTheInputs', 'notices an added route'],
  ['ignoresTheSignal', 'stops when its signal is aborted'],
  ['acceptsAnything', 'refuses a source without a file'],
  ['throwsAPlainError', 'refuses a source without a file'],
])('rejects an adapter that %s', async (defect, check) => {
  expect(await broken(defect)).toContain(check);
});

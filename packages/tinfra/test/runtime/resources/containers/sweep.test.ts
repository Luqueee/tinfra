import { hostname } from 'node:os';
import { describe, expect, it } from 'vitest';
import { currentOwner, formatOwner } from '../../../../src/runtime/resources/containers';
import { reapOrphans } from '../../../../src/runtime/resources/containers/sweep';
import type { ContainerRuntime } from '../../../../src/runtime/resources/containers';

function runtimeWith(labelled: readonly { id: string; value: string }[], removed: string[]) {
  const runtime: ContainerRuntime = {
    run: () => Promise.reject(new Error('unused')),
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => labelled,
    removeAll: async (ids) => {
      if (ids.length === 0) throw new Error('Nothing to remove');
      removed.push(...ids);
    },
  };
  return runtime;
}

describe('reapOrphans', () => {
  it('removes only the containers whose owner is provably gone', async () => {
    const mine = await currentOwner();
    const removed: string[] = [];
    const swept = await reapOrphans(
      runtimeWith(
        [
          { id: 'alive', value: formatOwner(mine) },
          { id: 'dead', value: formatOwner({ host: hostname(), pid: 2 ** 22, started: '1' }) },
          { id: 'reused', value: formatOwner({ ...mine, started: `${mine.started}-old` }) },
          { id: 'elsewhere', value: formatOwner({ ...mine, host: 'other', pid: 2 ** 22 }) },
          { id: 'foreign', value: 'something else' },
        ],
        removed,
      ),
      { signal: AbortSignal.timeout(5000) },
    );
    expect(swept).toEqual(['dead', 'reused']);
    expect(removed).toEqual(['dead', 'reused']);
  });

  it('removes nothing when nothing is labelled', async () => {
    const removed: string[] = [];
    expect(
      await reapOrphans(runtimeWith([], removed), { signal: AbortSignal.timeout(5000) }),
    ).toEqual([]);
    expect(removed).toEqual([]);
  });
});

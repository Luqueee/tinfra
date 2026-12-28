import { describe, expect, it, vi } from 'vitest';
import { atOnce } from '../../../src/protocols/at-once';
import { counted, pause } from './apps';
import type { Creating } from './apps';

const reason = new Error('the test timed out');

/** Two operations that take a while, with a hook to cancel from `given` or `read`. */
function slow(hooks: { given?: () => void; read?: () => void; started?: () => void }) {
  let operations = 0;
  const operation = async () => {
    hooks.started?.();
    operations++;
    await pause();
  };
  const scenario: Creating<void> = {
    given: () => hooks.given?.(),
    run: { first: operation, second: operation },
    read: () => {
      hooks.read?.();
      return 0;
    },
  };
  return { ...counted(scenario), operations: () => operations };
}

/** Longer than the pause between the rounds: whatever was to start has started. */
const later = () => pause(1200);

describe('atOnce, cancelled', () => {
  it('does nothing with a signal that already aborted', async () => {
    const { count, scenario } = slow({});
    await expect(atOnce({ ...scenario, signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
    expect(count).toEqual({ given: 0, started: 0, read: 0 });
  });

  it('stops during the pause between the rounds', async () => {
    const controller = new AbortController();
    let reads = 0;
    const { count, scenario } = slow({
      read: () => {
        if (++reads === 2) setTimeout(() => controller.abort(reason), 50);
      },
    });
    await expect(atOnce({ ...scenario, signal: controller.signal })).rejects.toBe(reason);
    await later();
    expect(count).toEqual({ given: 2, started: 4, read: 2 });
  });

  it('starts no operation when it aborts during their delays', async () => {
    const controller = new AbortController();
    // The longest delay, so that both operations are surely still waiting.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    let givens = 0;
    const { count, scenario } = slow({
      given: () => {
        if (++givens === 5) setTimeout(() => controller.abort(reason), 2);
      },
    });
    try {
      await expect(atOnce({ ...scenario, signal: controller.signal })).rejects.toBe(reason);
      await pause(100);
      expect(count).toEqual({ given: 5, started: 8, read: 4 });
    } finally {
      random.mockRestore();
    }
  });

  it('rejects while both operations run, and tries no more', async () => {
    const controller = new AbortController();
    let started = 0;
    const { count, scenario, operations } = slow({
      started: () => {
        // The tenth is the second of the first attempt at once.
        if (++started === 10) setTimeout(() => controller.abort(reason), 1);
      },
    });
    await expect(atOnce({ ...scenario, signal: controller.signal })).rejects.toBe(reason);
    await pause(100);
    expect(count).toEqual({ given: 5, started: 10, read: 4 });
    expect(operations()).toBe(10);
  });
});

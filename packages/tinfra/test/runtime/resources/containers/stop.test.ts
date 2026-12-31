import { describe, expect, it } from 'vitest';
import {
  failStart,
  stopAndRemove,
  stopSeconds,
} from '../../../../src/runtime/resources/containers';
import type { ContainerStop } from '../../../../src/runtime/resources/containers';

const running = () => new AbortController().signal;

function engine(stop: ContainerStop['stop'], remove = async () => {}) {
  const calls: string[] = [];
  const container: ContainerStop = {
    stop: (signal) => {
      calls.push('stop');
      return stop(signal);
    },
    remove: () => {
      calls.push('remove');
      return remove();
    },
  };
  return { calls, container };
}

const errorsOf = (work: Promise<unknown>) =>
  work.then(
    (): unknown[] => [],
    (error: unknown): unknown[] => {
      if (!(error instanceof AggregateError)) return [error];
      const listed: unknown[] = error.errors;
      return listed;
    },
  );

describe('the grace of a stop', () => {
  it.each([
    [0, 0],
    [500, 1],
    [1500, 2],
    [5000, 5],
    [undefined, 10],
  ])('gives %s ms to an engine as %s s', (ms, seconds) => {
    expect(stopSeconds(ms)).toBe(seconds);
  });

  it.each([-1, 1.5, Number.NaN, Infinity, 2_147_483_648])('refuses %s ms', (ms) => {
    expect(() => stopSeconds(ms)).toThrow('stopTimeoutMs');
  });
});

describe('stopping and removing', () => {
  it('stops before removing', async () => {
    const { calls, container } = engine(async () => {});
    await stopAndRemove(container, running());
    expect(calls).toEqual(['stop', 'remove']);
  });

  it('does not stop once the deadline has passed', async () => {
    const { calls, container } = engine(async () => {});
    await stopAndRemove(container, AbortSignal.abort());
    expect(calls).toEqual(['remove']);
  });

  it('gives up a stop that outlasts the deadline, and removes', async () => {
    const { calls, container } = engine(() => new Promise(() => {}));
    await stopAndRemove(container, AbortSignal.timeout(20));
    expect(calls).toEqual(['stop', 'remove']);
  });

  it('removes after a stop that throws, and reports it', async () => {
    const failure = new Error('stop');
    const { calls, container } = engine(() => {
      throw failure;
    });
    expect(await errorsOf(stopAndRemove(container, running()))).toEqual([failure]);
    expect(calls).toEqual(['stop', 'remove']);
  });

  it('reports the stop and then the removal when both fail', async () => {
    const stop = new Error('stop');
    const remove = new Error('remove');
    const { container } = engine(
      () => Promise.reject(stop),
      () => Promise.reject(remove),
    );
    expect(await errorsOf(stopAndRemove(container, running()))).toEqual([stop, remove]);
  });
});

describe('a failed start', () => {
  it('keeps its own failure first when what undoes it throws', async () => {
    const failure = new Error('start');
    const left = new Error('left');
    const undone = failStart(failure, () => {
      throw left;
    });
    expect(await errorsOf(undone)).toEqual([failure, left]);
  });
});

import { external } from '../../../../src/infrastructure';
import { expect, it, vi } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';

/** Records which values were built and released, to see what a stack acquires and when it lets go. */
function stackProject() {
  const events: string[] = [];
  const track = (name: string) => () => {
    events.push(`build ${name}`);
    return { name };
  };
  const dispose = (value: { name: string }) => {
    events.push(`release ${value.name}`);
  };
  const stack = tinfra
    .bind('db', external({ url: 'postgres://db' }))
    .value('dep', track('dep'), { scope: 'test', needs: ['db'], dispose })
    .value('top', track('top'), { scope: 'test', needs: ['dep'], dispose })
    .value('other', track('other'), { scope: 'test', needs: ['db'], dispose });
  return { stack, events };
}

it('acquires only the needs and what they need, and returns what the callback returns', async () => {
  const { stack, events } = stackProject();
  const result = await stack.run({ needs: ['top'] }, async (_, { get }) => {
    expect(events).toEqual(['build dep', 'build top']);
    const [db, top] = await get(['db', 'top']);
    return { url: db.url, top: top.name };
  });
  expect(result).toEqual({ url: 'postgres://db', top: 'top' });
  expect(events).toEqual(['build dep', 'build top', 'release top', 'release dep']);
});

it('acquires a binding outside the needs when get asks for it', async () => {
  const { stack, events } = stackProject();
  await stack.run({ needs: ['db'] }, async (_, { get }) => {
    expect(events).toEqual([]);
    expect((await get('other')).name).toBe('other');
  });
  expect(events).toEqual(['build other', 'release other']);
});

it('releases when the callback throws and rethrows its error', async () => {
  const { stack, events } = stackProject();
  await expect(
    stack.run({ needs: ['dep'] }, async () => {
      throw new Error('boom');
    }),
  ).rejects.toThrow('boom');
  expect(events).toEqual(['build dep', 'release dep']);
});

it('releases and rejects with the reason when the signal aborts', async () => {
  const { stack, events } = stackProject();
  const controller = new AbortController();
  let running: Promise<unknown> | undefined;
  await new Promise<void>((started) => {
    running = stack.run({ needs: ['dep'], signal: controller.signal }, () => {
      started();
      return new Promise(() => {});
    });
  });
  controller.abort(new Error('stop it'));
  await expect(running).rejects.toThrow('stop it');
  expect(events).toEqual(['build dep', 'release dep']);
});

it('does not acquire anything when the signal is already aborted', async () => {
  const { stack, events } = stackProject();
  await expect(
    stack.run({ needs: ['dep'], signal: AbortSignal.abort(new Error('early')) }, () => 1),
  ).rejects.toThrow('early');
  expect(events).toEqual([]);
});

it('keeps a started handle alive until it is disposed', async () => {
  const { stack, events } = stackProject();
  {
    await using lab = await stack.start({ needs: ['dep'] });
    expect((await lab.get('dep')).name).toBe('dep');
    expect(events).toEqual(['build dep']);
  }
  expect(events).toEqual(['build dep', 'release dep']);
});

it('releases a started handle once, however many times it is closed', async () => {
  const { stack, events } = stackProject();
  const lab = await stack.start({ needs: ['dep'] });
  await Promise.all([lab.close(), lab.close()]);
  await lab.close();
  await lab[Symbol.asyncDispose]();
  expect(events).toEqual(['build dep', 'release dep']);
  await expect(lab.get('dep')).rejects.toThrow('after its test has finished');
});

it('rejects a start that failed, with nothing left acquired', async () => {
  const { stack, events } = stackProject();
  const failing = stack.value(
    'bad',
    () => {
      throw new Error('cannot build');
    },
    { scope: 'test', needs: ['dep'] },
  );
  await expect(failing.start({ needs: ['bad'] })).rejects.toThrow('cannot build');
  expect(events).toEqual(['build dep', 'release dep']);
});

const noop = (): void => undefined;

/**
 * Records the signals sent instead of delivering them. A probe (signal 0) is not one and still
 * reaches the process: the sweep of a concurrent session asks whether other owners are alive.
 */
function killSpy(sent: (pid: number, signal: string | number | undefined) => void) {
  const probe = process.kill.bind(process);
  return vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
    if (signal === 0) return probe(pid, 0);
    sent(pid, signal);
    return true;
  });
}

/** A `slow` value that stays unbuilt until `release()`, to interrupt a stack while it is still opening. */
function slowStack() {
  const { stack, events } = stackProject();
  let release: () => void = noop;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let entered: () => void = noop;
  const building = new Promise<void>((resolve) => (entered = resolve));
  const slow = stack.value(
    'slow',
    async () => {
      events.push('building slow');
      entered();
      await gate;
      return { name: 'slow' };
    },
    { scope: 'test', needs: ['dep'], dispose: () => void events.push('release slow') },
  );
  return { slow, events, building, release };
}

it('tears down a start aborted while it is still acquiring, and rejects with the reason', async () => {
  const { slow, events, building, release } = slowStack();
  const controller = new AbortController();
  const opening = slow.start({ needs: ['slow'], signal: controller.signal });
  const outcome = expect(opening).rejects.toThrow('too slow');
  await building;
  controller.abort(new Error('too slow'));
  release();
  await outcome;
  expect(events).toEqual(['build dep', 'building slow', 'release slow', 'release dep']);
});

it('raises a signal that arrives while start is acquiring only after the teardown', async () => {
  const { slow, events, building, release } = slowStack();
  const raised: unknown[] = [];
  const kill = killSpy((pid, signal) => {
    raised.push([pid === process.pid, signal, [...events]]);
  });
  try {
    const opening = slow.start({ needs: ['slow'] });
    const outcome = expect(opening).rejects.toThrow('Interrupted by SIGTERM');
    await building;
    process.emit('SIGTERM');
    release();
    await outcome;
  } finally {
    kill.mockRestore();
  }
  expect(raised).toEqual([
    [true, 'SIGTERM', ['build dep', 'building slow', 'release slow', 'release dep']],
  ]);
});

it('closes a started handle on a signal and then raises it', async () => {
  const { stack, events } = stackProject();
  const raised: unknown[] = [];
  const kill = killSpy((pid, signal) => {
    raised.push([pid === process.pid, signal, [...events]]);
  });
  try {
    const lab = await stack.start({ needs: ['dep'] });
    process.emit('SIGTERM');
    await vi.waitFor(() => expect(raised).toHaveLength(1));
    await lab.close();
  } finally {
    kill.mockRestore();
  }
  expect(raised).toEqual([[true, 'SIGTERM', ['build dep', 'release dep']]]);
});

it('acquires nothing for empty needs until get asks, and releases it on close', async () => {
  const { stack, events } = stackProject();
  const lab = await stack.start({ needs: [] });
  expect(lab.values).toEqual({});
  expect(events).toEqual([]);
  await lab.get('dep');
  await lab.close();
  expect(events).toEqual(['build dep', 'release dep']);
});

it('exposes in values the requested bindings only, the same ones get returns', async () => {
  const { stack } = stackProject();
  await using lab = await stack.start({ needs: ['top'] });
  expect(Object.keys(lab.values)).toEqual(['top']);
  expect(await lab.get('top')).toBe(lab.values.top);
  await stack.run({ needs: ['top'] }, async (values, { get }) => {
    expect(Object.keys(values)).toEqual(['top']);
    expect(await get('top')).toBe(values.top);
  });
});

it('returns a tuple in the asked order, with a repeated name built once', async () => {
  const { stack, events } = stackProject();
  await using lab = await stack.start({ needs: [] });
  const [dep, other, again] = await lab.get(['dep', 'other', 'dep']);
  expect([dep.name, other.name]).toEqual(['dep', 'other']);
  expect(again).toBe(dep);
  expect(events.filter((event) => event === 'build dep')).toHaveLength(1);
});

it('keeps bindings named like the handle apart from its methods and context', async () => {
  const named = tinfra
    .value('get', () => 'a', { scope: 'test' })
    .value('close', () => 'b', { scope: 'test' })
    .value('signal', () => 'c', { scope: 'test' })
    .value('then', () => 'd', { scope: 'test' });
  const needs = ['get', 'close', 'signal', 'then'] as const;
  await using lab = await named.start({ needs });
  // Read name by name: an object literal with `then` would be a thenable.
  expect(needs.map((name) => lab.values[name])).toEqual(['a', 'b', 'c', 'd']);
  expect(await lab.get('close')).toBe('b');
  await named.run({ needs }, async (selected, context) => {
    expect(needs.map((name) => selected[name])).toEqual(['a', 'b', 'c', 'd']);
    expect(context.signal.aborted).toBe(false);
    expect(await context.get('signal')).toBe('c');
  });
});

it('keeps what the callback returns or throws, falsy or not', async () => {
  const { stack } = stackProject();
  expect(await stack.run({ needs: [] }, () => 0)).toBe(0);
  expect(await stack.run({ needs: [] }, async () => '')).toBe('');
  for (const thrown of [0, '', false, null, undefined]) {
    const running = stack.run({ needs: ['dep'] }, () => {
      throw thrown;
    });
    await expect(running).rejects.toBe(thrown);
  }
});

it('delivers a failed release once: leaving the scope during or after close does not', async () => {
  const refused = new Error('release');
  let releases = 0;
  const project = stackProject().stack.value('leak', () => ({}), {
    scope: 'test',
    needs: ['db'],
    dispose: () => {
      releases += 1;
      throw refused;
    },
  });
  {
    await using lab = await project.start({ needs: ['leak'] });
    const closing = expect(lab.close()).rejects.toBe(refused);
    await expect(lab[Symbol.asyncDispose]()).resolves.toBeUndefined();
    await closing;
  }
  expect(releases).toBe(1);
});

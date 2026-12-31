import { readdir } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  cache,
  localFiles,
  type ComponentEvent,
  type ComponentSource,
} from '../../../../src/infrastructure/components';
import { code, component, deferred, inStore, locked, stalled, types, useStore } from './fixture';

/** A source that answers only once `open` is called. */
function gated() {
  const gate = deferred();
  const asked = deferred();
  const calls: string[] = [];
  const source: ComponentSource = {
    fetch: async (artifact, context) => {
      calls.push(artifact.name);
      asked.resolve();
      await gate.promise;
      return localFiles().fetch(artifact, context);
    },
  };
  return { source, calls, asked: asked.promise, open: () => gate.resolve() };
}

/** Pulls and resolves `joined` once it waits on another caller's work. */
function waiter(cwd: string, source: ComponentSource, signal?: AbortSignal) {
  const joined = deferred();
  const events: ComponentEvent[] = [];
  const onEvent = (event: ComponentEvent) => {
    events.push(event);
    if (event.type === 'waiting') joined.resolve();
  };
  const options = { cwd, components: [component({}, source)], onEvent };
  const result = cache.pull(signal ? { ...options, signal } : options);
  return { result, events, joined: joined.promise };
}

useStore();

describe('identical resolutions in one process', () => {
  it('share one fetch per artifact', async () => {
    const { cwd } = await locked();
    const { source, calls, asked, open } = gated();
    const first = waiter(cwd, source);
    await asked;
    const second = waiter(cwd, source);
    await second.joined;
    open();
    await expect(first.result).resolves.toMatchObject([{ cached: false }]);
    await expect(second.result).resolves.toMatchObject([{ cached: true }]);
    expect(calls).toHaveLength(3);
    expect(types(second.events)).toEqual(['waiting', 'cached']);
  });

  it('lets one waiter cancel without disturbing the others', async () => {
    const { cwd } = await locked();
    const { source, calls, asked, open } = gated();
    const cancel = new AbortController();
    const first = waiter(cwd, source, cancel.signal);
    await asked;
    const second = waiter(cwd, source);
    await second.joined;
    cancel.abort(new Error('stop'));
    await expect(first.result).rejects.toThrow('stop');
    open();
    await expect(second.result).resolves.toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  it('aborts the fetch when the last waiter leaves, and retains no failure', async () => {
    const { cwd } = await locked();
    const started = deferred();
    const state = { aborted: false };
    const source = stalled(started.resolve, state);
    const cancels = [new AbortController(), new AbortController()];
    const first = waiter(cwd, source, cancels[0]?.signal);
    await started.promise;
    const second = waiter(cwd, source, cancels[1]?.signal);
    await second.joined;
    const rejected = [first, second].map(({ result }) => expect(result).rejects.toThrow('stop'));
    for (const cancel of cancels) cancel.abort(new Error('stop'));
    await Promise.all(rejected);
    expect(state.aborted).toBe(true);
    expect(await readdir(inStore('staging'))).toEqual([]);
    await expect(cache.pull({ cwd, components: [component()] })).resolves.toMatchObject([
      { cached: false },
    ]);
  });

  it('gives every waiter the failure, then tries again', async () => {
    const { cwd } = await locked();
    const broken: ComponentSource = { fetch: async () => Promise.reject(new Error('down')) };
    await expect(waiter(cwd, broken).result).rejects.toEqual(code('input_failed'));
    await expect(waiter(cwd, localFiles()).result).resolves.toHaveLength(1);
  });
});

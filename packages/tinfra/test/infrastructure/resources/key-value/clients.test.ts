import { describe, expect, it } from 'vitest';
import { docker } from '../../../../src/infrastructure/engines';
import { dragonfly, redis, valkey } from '../../../../src/infrastructure/resources';
import { tinfra } from '../../../../src/runtime/environment';
import type { Subscription } from '../../../../src/runtime/databases';

/** The client a binding hands a test, on each real server, so it needs Docker. */
const servers = { redis, valkey, dragonfly };
const fresh = (name: keyof typeof servers) =>
  tinfra.use(docker()).bind('store', servers[name](), { fresh: 'test' });

async function rest(events: Subscription) {
  for await (const event of events) expect(event).toBeDefined();
}

describe.each(['redis', 'valkey', 'dragonfly'] as const)('the client of a %s binding', (name) => {
  it('keeps two tests apart, and the end of one ends only its own reads', async () => {
    await using session = await fresh(name).runtime.session(['store']);
    const [first, second] = await Promise.all([session.test(['store']), session.test(['store'])]);
    const a = first.values.store.client;
    const b = second.values.store.client;

    const [inA, inB] = await Promise.all([a.subscribe(['jobs']), b.subscribe(['jobs'])]);
    await Promise.all([a.set('job', 'a'), b.set('job', 'b')]);
    const heard = await Promise.all([a.publish('jobs', 'from a'), b.publish('jobs', 'from b')]);
    expect(heard).toEqual([1, 1]);
    expect((await inA.receive({ timeoutMs: 5000 })).message).toBe('from a');
    expect((await inB.receive({ timeoutMs: 5000 })).message).toBe('from b');
    expect([await a.get('job'), await b.get('job')]).toEqual(['a', 'b']);

    // A logical database is a lease on the same private server, and goes away with its test.
    const leased = await a.database(1);
    await leased.set('job', 'leased');
    expect(await (await b.database(1)).exists('job')).toBe(false);

    const pending = expect(inA.receive({ timeoutMs: 60_000 })).rejects.toThrow('aborted');
    await first.close({ failed: true });
    await pending;
    await expect(a.get('job')).rejects.toThrow('closed');
    await expect(leased.get('job')).rejects.toThrow('aborted');

    await b.publish('jobs', 'still here');
    expect((await inB.receive({ timeoutMs: 5000 })).message).toBe('still here');
    // A loop that still waits when its test ends is cancelled, like any other read.
    const iterating = expect(rest(inB)).rejects.toThrow('aborted');
    await second.close();
    await iterating;
  }, 300_000);

  it('ends a pending read when the run is cancelled', async () => {
    const cancelled = new AbortController();
    await using session = await fresh(name).runtime.session(['store'], {
      signal: cancelled.signal,
    });
    const test = await session.test(['store']);
    const events = await test.values.store.client.subscribe(['jobs']);
    const pending = expect(events.receive({ timeoutMs: 60_000 })).rejects.toThrow();
    cancelled.abort(new Error('stopped'));
    await pending;
  }, 300_000);
});

import { describe, expect, it } from 'vitest';
import { ref } from '../../../src';
import type { Ref, Resource } from '../../../src';
import { tinfra } from '../../../src/runtime/environment';
import { withSession } from '../../../src/runtime/execution';
import { targetsOf } from '../../../src/runtime/resources';

/** A local resource whose leases carry what `view` returns. */
function local<V>(events: string[], view: () => V) {
  return {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      local: true as const,
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'local://net' },
        view: view(),
        ready: async () => {},
        release: async () => void events.push('release'),
      }),
    },
  };
}

/** A dependent whose `seen` output echoes the input it received. */
function dependent(events: string[], input: Ref): Resource<{ seen: string }> {
  return {
    kind: 'echo',
    config: {},
    inputs: { NET: input },
    provider: {
      kind: 'echo',
      ownership: 'owned',
      outputs: ['seen'],
      async acquire(_config, received) {
        events.push('dependent');
        return {
          outputs: { seen: received['NET'] ?? '' },
          ready: async () => {},
          release: async () => {},
        };
      },
    },
  };
}

function network() {
  const events: string[] = [];
  let made = 0;
  const resource = local(events, () => ({ id: ++made }));
  const project = tinfra
    .bind('net', resource)
    .bind('api', ({ net }) => dependent(events, ref(net, 'url')));
  return { project, resource, events };
}

/** `target` with a `then`, set so that the linter does not take this file for a thenable. */
function withThen(target: object, then: unknown) {
  Reflect.set(target, 'then', then);
  return target;
}

describe('the view of a local resource', () => {
  it('reaches each test of a manual session attached to a host, and only there', async () => {
    const { project, events } = network();
    const host = await project.runtime.host(['net', 'api']);
    const session = await project.runtime.session(['net', 'api'], { connection: host.connection });
    const suite = await session.suite(['net', 'api']);
    const first = await suite.test(['net', 'api']);
    const second = await suite.test(['net']);
    expect(first.values.net).toEqual({ id: 1 });
    expect(second.values.net).toEqual({ id: 2 });
    expect(first.values.api.seen).toBe('local://net');
    await first.close();
    await second.close();
    expect(events.filter((event) => event === 'release')).toHaveLength(2);
    await session.close();
    await host.close();
  });

  it('is what a script reads from its values and from get, the same one each time', async () => {
    const { project, events } = network();
    await project.run({ needs: ['net'] }, async (values, { get }) => {
      expect(values.net).toEqual({ id: 1 });
      expect(await get('net')).toBe(values.net);
      expect((await get('api')).seen).toBe('local://net');
    });
    expect(events).toEqual(['dependent', 'release']);
  });

  it('never reaches the outputs or the callback of withSession', async () => {
    const { resource } = network();
    await withSession({ net: resource }, async (...received) => {
      expect(received).toHaveLength(1);
      expect(received[0].outputs).toEqual({ net: { url: 'local://net' } });
    });
  });

  it('may hold a string called then', async () => {
    const view = withThen({}, 'data');
    const project = tinfra.bind(
      'net',
      local([], () => view),
    );
    await using running = await project.start({ needs: ['net'] });
    expect(await running.get('net')).toBe(view);
  });

  it('may be frozen, and still carries what was declared about it', async () => {
    const view = Object.freeze({});
    const limits = { maxInjections: 1 };
    const project = tinfra.bind(
      'net',
      local([], () => view),
      { limits },
    );
    await using running = await project.start({ needs: ['net'] });
    expect(await running.get('net')).toBe(view);
    expect(targetsOf(view)?.own.limits).toEqual(limits);
  });

  let called = 0;
  const thenable = () => {
    called += 1;
  };

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'controller'],
    ['a thenable object', withThen({}, thenable)],
    ['a thenable function', withThen(() => {}, thenable)],
  ])('refuses %s and releases the lease before anything receives it', async (_kind, view) => {
    const events: string[] = [];
    const project = tinfra
      .bind(
        'net',
        local(events, () => view),
      )
      .bind('api', ({ net }) => dependent(events, ref(net, 'url')));
    const message: unknown = expect.stringContaining('needs a view');
    await expect(project.start({ needs: ['api'] })).rejects.toMatchObject({
      id: 'net',
      phase: 'ready',
      cause: { message },
    });
    expect(events).toEqual(['release']);
    expect(called).toBe(0);
  });
});

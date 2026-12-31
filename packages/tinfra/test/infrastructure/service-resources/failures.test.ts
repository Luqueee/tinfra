import { describe, expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import { componentProvider } from '../../../src/infrastructure/service-resources/provider';
import { declared, prepare, resource, stateDirectories, useCache } from './fixture';
import type { ComponentResourceOptions } from '../../../src/infrastructure/service-resources';

useCache();

async function failure(options: Partial<ComponentResourceOptions<'url' | 'name'>>) {
  const component = await prepare();
  const before = await stateDirectories();
  const app = tinfra.bind('engine', resource(component, options));
  const error: unknown = await app.start({ needs: ['engine'] }).then(
    () => new Error('it started'),
    (thrown: unknown) => thrown,
  );
  expect(await stateDirectories()).toEqual(before);
  let message = '';
  for (let at = error; at instanceof Error; at = at.cause) message += `${at.message}\n`;
  return message;
}

describe('a component that does not start', () => {
  it.each([
    ['malformed', 'a message is malformed'],
    ['oversized', 'larger than 64 KiB'],
    ['unterminated', 'larger than 64 KiB'],
    ['duplicate', 'a second message'],
    ['missing', 'did not report the output "name"'],
    ['undeclared', 'reported the undeclared output "secret"'],
  ])(
    'fails on a %s reply without showing values',
    async (mode, why) => {
      const message = await failure({ inputs: { mode, password: 'super-secret-input' } });
      expect(message).toContain('Component resource "engine"');
      expect(message).toContain(why);
      expect(message).not.toContain('super-secret-input');
      expect(message).not.toContain('hunter2-value');
    },
    30_000,
  );

  it.each(['missing', 'undeclared'])(
    'redacts the values of a rejected %s reply from its output',
    async (mode) => {
      const message = await failure({ inputs: { mode } });
      expect(message).toContain('generated [redacted]');
      expect(message).not.toContain('hunter2-value');
    },
    30_000,
  );

  it('names both protocol versions', async () => {
    const message = await failure({ entry: 'other.js' });
    expect(message).toContain('protocol 2, Tinfra speaks 1');
  });

  it('ends a noisy failure with a bounded tail of its output', async () => {
    const message = await failure({ inputs: { mode: 'noisy' } });
    expect(message).toContain('engine gave up');
    expect(message).toContain('engine noise 3999');
    expect(message).not.toContain('engine noise 1 ');
    expect(message.length).toBeLessThan(80_000);
  }, 30_000);

  it('waits for every condition of a group within the one deadline', async () => {
    const message = await failure({
      ready: {
        all: [{ type: 'tcp' }, { type: 'probe', probe: async () => false }],
        timeoutMs: 2000,
      },
    });
    expect(message).toContain('its endpoint was not ready within 2000 ms');
    expect(message).toContain('probe returned false');
  }, 30_000);

  it('gives up after the readiness deadline', async () => {
    const message = await failure({
      inputs: { mode: 'silent' },
      ready: { type: 'tcp', timeoutMs: 500 },
    });
    expect(message).toContain('did not report within 500 ms');
    const probed = await failure({
      ready: { type: 'probe', probe: async () => false, timeoutMs: 2000 },
    });
    expect(probed).toContain('its endpoint');
  }, 30_000);

  it('stops before component code when it is missing offline', async () => {
    await prepare();
    let fetched = false;
    const remote = declared(undefined, {
      fetch: async () => {
        fetched = true;
        throw new Error('the network was used');
      },
    });
    process.env['TINFRA_OFFLINE'] = '1';
    try {
      const app = tinfra.bind('engine', resource(remote));
      await expect(app.start({ needs: ['engine'] })).rejects.toThrow('failed during acquire');
    } finally {
      delete process.env['TINFRA_OFFLINE'];
    }
    expect(fetched).toBe(false);
  });
});

const lease = async (inputs: Record<string, string>, signal: AbortSignal) => {
  const component = await prepare();
  const made = resource(component);
  return componentProvider(['url', 'name']).acquire(made.config, inputs, {
    id: 'engine',
    session: 'test',
    signal,
    capabilities: {},
    report: () => {},
  });
};
const signalled = () => AbortSignal.timeout(0);

describe('abort', () => {
  it('during the fetch leaves nothing', async () => {
    const before = await stateDirectories();
    await expect(lease({}, AbortSignal.abort(new Error('stop')))).rejects.toThrow('stop');
    expect(await stateDirectories()).toEqual(before);
  });

  it.each(['silent', ''])(
    'during the handshake or readiness (mode "%s") stops the process',
    async (mode) => {
      const before = await stateDirectories();
      const held = await lease({ mode }, new AbortController().signal);
      const controller = new AbortController();
      const ready = held.ready({ signal: controller.signal });
      controller.abort(new Error('stop'));
      await expect(ready).rejects.toThrow('stop');
      await held.release({ signal: signalled() });
      await held.release({ signal: signalled() });
      expect(await stateDirectories()).toEqual(before);
    },
    30_000,
  );

  it('at release still leaves nothing, also when SIGTERM is ignored', async () => {
    const before = await stateDirectories();
    const held = await lease({ mode: 'stubborn' }, new AbortController().signal);
    await held.ready({ signal: new AbortController().signal });
    const { url } = held.outputs;
    await held.release({ signal: AbortSignal.abort() });
    await expect(fetch(url)).rejects.toThrow();
    expect(await stateDirectories()).toEqual(before);
  }, 30_000);

  it('rejects `failed` with the exit status, and a second message, while held', async () => {
    const died = await lease({}, new AbortController().signal);
    await died.ready({ signal: new AbortController().signal });
    fetch(`${died.outputs.url}/exit`).catch(() => {});
    await expect(died.failed).rejects.toThrow('code 3');
    await died.release({ signal: signalled() });

    const talked = await lease({}, new AbortController().signal);
    await talked.ready({ signal: new AbortController().signal });
    await fetch(`${talked.outputs.url}/second`);
    await expect(talked.failed).rejects.toThrow('second message');
    await talked.release({ signal: signalled() });
  }, 30_000);
});

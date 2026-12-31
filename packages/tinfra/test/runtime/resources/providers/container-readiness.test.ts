import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import type {
  ContainerRuntime,
  RunningContainer,
} from '../../../../src/runtime/resources/containers';
import { ResourceError, withSession } from '../../../../src/runtime/execution';
import { container } from '../../../../src/runtime/resources/providers';
import type { ContainerOptions } from '../../../../src/runtime/resources/providers';

interface Observed {
  readonly port?: number;
  readonly exec?: RunningContainer['exec'];
  readonly logs?: (options?: { readonly sinceStart?: boolean }) => string;
  readonly inspect?: RunningContainer['inspect'];
}

function platform({ port = 1, exec, logs, inspect }: Observed = {}) {
  const calls = { run: 0, removed: 0, ran: [] as string[] };
  const runtime: ContainerRuntime = {
    async run() {
      calls.run += 1;
      return {
        id: 'c',
        host: '127.0.0.1',
        ports: { 80: port },
        async exec(command, options) {
          calls.ran.push(command.join(' '));
          return exec ? exec(command, options) : { exitCode: 0, stdout: '' };
        },
        logs: async (options) => logs?.(options) ?? '',
        ...(inspect ? { inspect } : {}),
        async remove() {
          calls.removed += 1;
        },
      };
    },
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  return { runtime, calls };
}

const endpoints = { url: { protocol: 'http', port: 80 } } as const;

const start = (
  runtime: ContainerRuntime,
  ready: ContainerOptions<string, typeof endpoints>['ready'],
) =>
  withSession(
    {
      app: container({
        image: 'x',
        endpoints,
        ...(ready ? { ready } : {}),
      }),
    },
    async () => 'ready',
    { capabilities: { containers: runtime } },
  );

async function failure(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    if (error instanceof ResourceError) return String(error.cause);
    throw error;
  }
  throw new Error('Expected the session to fail');
}

/** Runs `use` with the port of a server that answers 200. */
async function serving(use: (port: number) => Promise<void>): Promise<void> {
  const server = createServer((_, response) => response.end());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No server port');
    await use(address.port);
  } finally {
    server.close();
  }
}

const exec = (program: string) => ({ type: 'exec', command: [program] }) as const;
const failing = (program: string) => async (command: readonly string[]) => ({
  exitCode: command[0] === program ? 1 : 0,
  stdout: '',
});

const bootLogs = () => 'boot\nServer ready\n';

describe('grouped readiness', () => {
  it('counts a log line written before the wait, and only together with the rest', async () => {
    const ready = {
      all: [{ type: 'log', matches: /server ready/gi }, exec('up')],
      timeoutMs: 300,
    } as const;
    await expect(start(platform({ logs: bootLogs }).runtime, ready)).resolves.toBe('ready');
    const { runtime } = platform({ logs: bootLogs, exec: failing('up') });
    expect(await failure(start(runtime, ready))).toContain('exec exited 1');
  });

  it('does not accept conditions that were never true at the same time', async () => {
    let listening = true;
    let asked = 0;
    const { runtime } = platform({
      async exec(command) {
        if (command[0] === 'first') return { exitCode: listening ? 0 : 1, stdout: '' };
        asked += 1;
        // The other condition only holds once the first one has stopped holding.
        if (asked > 2) listening = false;
        return { exitCode: asked > 2 ? 0 : 1, stdout: '' };
      },
    });
    const ready = { all: [exec('first'), exec('second')], timeoutMs: 1000 } as const;
    expect(await failure(start(runtime, ready))).toContain('exec exited 1');
  });

  it('takes another alternative once the one that won stops holding', async () => {
    let flipped = false;
    let asked = 0;
    const { runtime } = platform({
      async exec([program]) {
        if (program === 'first') return { exitCode: flipped ? 1 : 0, stdout: '' };
        if (program === 'second') return { exitCode: flipped ? 0 : 1, stdout: '' };
        asked += 1;
        flipped = asked > 2;
        return { exitCode: flipped ? 0 : 1, stdout: '' };
      },
    });
    const ready = {
      all: [{ any: [exec('first'), exec('second')] }, exec('third')],
      timeoutMs: 2000,
    } as const;
    await expect(start(runtime, ready)).resolves.toBe('ready');
  });

  it.each([
    ['the group', { any: [exec('first'), exec('second')], timeoutMs: 200 }],
    [
      'each alternative',
      {
        any: [
          { ...exec('first'), timeoutMs: 200 },
          { ...exec('second'), timeoutMs: 200 },
        ],
      },
    ],
  ] as const)('still asks every alternative after the deadline of %s', async (_, either) => {
    let asked = 0;
    const { runtime } = platform({
      async exec([program]) {
        if (program === 'slow') asked += 1;
        // `second` only starts to hold, and `first` stops, when `slow` is met.
        const held = program === 'first' ? asked < 3 : asked >= 3;
        return { exitCode: held ? 0 : 1, stdout: '' };
      },
    });
    const ready = { all: [either, exec('slow')], timeoutMs: 5000 } as const;
    await expect(start(runtime, ready)).resolves.toBe('ready');
  });

  it('keeps the deadline of a condition that stops holding after it was met', async () => {
    let asked = 0;
    const { runtime } = platform({
      async exec([program]) {
        if (program === 'slow') asked += 1;
        // `first` holds until the other one, which takes longer than the deadline, is met.
        const held = program === 'first' ? asked < 3 : asked >= 3;
        return { exitCode: held ? 0 : 1, stdout: '' };
      },
    });
    const ready = {
      all: [{ ...exec('first'), timeoutMs: 200 }, exec('slow')],
      timeoutMs: 5000,
    } as const;
    expect(await failure(start(runtime, ready))).toContain('not ready within 200 ms');
  });
});

describe('the evidence of one start', () => {
  it('fails when the container starts again during the wait', async () => {
    let asked = 0;
    const { runtime, calls } = platform({
      logs: () => 'ready\n',
      exec: async () => ({ exitCode: (asked += 1) >= 3 ? 0 : 1, stdout: '' }),
      inspect: async () => ({ running: true, startedAt: asked < 2 ? 'first' : 'second' }),
    });
    const ready = { all: [{ type: 'log', matches: /ready/ }, exec('up')] } as const;
    expect(await failure(start(runtime, ready))).toContain('restarted while starting');
    expect(calls.removed).toBe(1);
  });

  it('remembers a line that the log of the container no longer holds', async () => {
    let asked = 0;
    let read = 0;
    const { runtime } = platform({
      logs: () => (read++ === 0 ? 'ready\n' : ''),
      exec: async () => ({ exitCode: (asked += 1) >= 3 ? 0 : 1, stdout: '' }),
    });
    const ready = { all: [{ type: 'log', matches: /ready/ }, exec('up')] } as const;
    await expect(start(runtime, ready)).resolves.toBe('ready');
  });

  it('does not show the query of an HTTP condition that fails', async () => {
    const ready = {
      type: 'http',
      path: '/ready?token=hunter2#top',
      status: 204,
      timeoutMs: 300,
    } as const;
    await serving(async (port) => {
      const error = await failure(start(platform({ port }).runtime, ready));
      expect(error).toContain('http /ready returned 200');
      expect(error).not.toContain('hunter2');
    });
  });

  it('matches a log pattern against each line', async () => {
    const { runtime } = platform({ logs: () => 'boot\nready\r\nserving\n' });
    await expect(start(runtime, { type: 'log', matches: /^ready$/ })).resolves.toBe('ready');
  });

  it('does not take the old log lines of a container that already stopped', async () => {
    const { runtime, calls } = platform({
      logs: () => 'ready\n',
      inspect: async () => ({ running: false }),
    });
    const ready = { type: 'log', matches: /ready/ } as const;
    expect(await failure(start(runtime, ready))).toContain('stopped while starting');
    expect(calls.removed).toBe(1);
  });

  it('counts an engine that does not answer against the same deadline', async () => {
    const { runtime, calls } = platform({ inspect: () => new Promise<never>(() => {}) });
    const ready = { type: 'imageHealth', timeoutMs: 200 } as const;
    expect(await failure(start(runtime, ready))).toContain('not ready within 200 ms');
    expect(calls.removed).toBe(1);
  });

  it('reads only what the last start of the container wrote', async () => {
    const asked: unknown[] = [];
    const { runtime } = platform({
      logs: (options) => {
        asked.push(options);
        return 'ready\n';
      },
    });
    await start(runtime, { type: 'log', matches: /ready/ });
    expect(asked).toEqual([{ sinceStart: true }]);
  });
});

describe('alternatives, deadlines and probes', () => {
  it('takes the alternative that succeeds and cancels the one that hangs', async () => {
    let cancelled = false;
    const hangs = {
      type: 'probe',
      probe: (_: unknown, { signal }: { readonly signal: AbortSignal }) =>
        new Promise<boolean>(() => {
          signal.addEventListener('abort', () => {
            cancelled = true;
          });
        }),
    } as const;
    const ready = { any: [hangs, { type: 'http', path: '/ready', endpoint: 'url' }] } as const;
    await serving(async (port) => {
      await expect(start(platform({ port }).runtime, ready)).resolves.toBe('ready');
    });
    expect(cancelled).toBe(true);
  });

  it('keeps asking the alternatives while another one hangs', async () => {
    let slow = 0;
    let lapsed = false;
    const { runtime } = platform({
      async exec([program]) {
        if (program === 'slow') return { exitCode: (slow += 1) >= 3 ? 0 : 1, stdout: '' };
        // `first` fails once, just when the other condition is met.
        const lapse = slow >= 3 && !lapsed;
        lapsed ||= lapse;
        return { exitCode: lapse ? 1 : 0, stdout: '' };
      },
    });
    const hangs = { type: 'probe', probe: () => new Promise<boolean>(() => {}) } as const;
    const ready = { all: [{ any: [exec('first'), hangs] }, exec('slow')] } as const;
    await expect(start(runtime, { ...ready, timeoutMs: 3000 })).resolves.toBe('ready');
  });

  it('ends at the earliest deadline that applies to a condition', async () => {
    const { runtime, calls } = platform({ exec: failing('up') });
    const ready = { all: [{ ...exec('up'), timeoutMs: 100 }], timeoutMs: 60_000 } as const;
    expect(await failure(start(runtime, ready))).toContain('not ready within 100 ms');
    expect(calls.removed).toBe(1);
  });

  it('asks a probe that resolves false again, with the outputs of the container', async () => {
    const seen: string[] = [];
    const { runtime } = platform({ port: 4321 });
    await start(runtime, {
      type: 'probe',
      probe: async (outputs) => seen.push(outputs.url ?? '') > 1,
    });
    expect(seen).toEqual(['http://127.0.0.1:4321', 'http://127.0.0.1:4321']);
  });

  it('does not take what is not a boolean for a probe that succeeded', async () => {
    const { runtime } = platform();
    // What a caller without types can pass.
    const answersText = Object.assign({ type: 'probe', probe: async () => false } as const, {
      probe: async () => 'no',
    });
    const error = await failure(start(runtime, answersText));
    expect(error).toContain('ready.probe must resolve true or false');
  });

  it('does not show what a probe threw', async () => {
    const { runtime } = platform();
    const error = await failure(
      start(runtime, {
        type: 'probe',
        probe: async () => {
          throw new Error('password=hunter2');
        },
      }),
    );
    expect(error).toContain('readiness probe threw');
    expect(error).not.toContain('hunter2');
  });

  it('fails as soon as the container stops running', async () => {
    const { runtime, calls } = platform({
      exec: failing('up'),
      inspect: async () => ({ running: false }),
    });
    expect(await failure(start(runtime, exec('up')))).toContain('stopped while starting');
    expect(calls.removed).toBe(1);
  });
});

describe('image health readiness', () => {
  it('waits until the health check reports healthy', async () => {
    const reports = ['starting', 'starting', 'unhealthy', 'healthy'] as const;
    let asked = 0;
    const { runtime } = platform({
      inspect: async () => ({ running: true, health: reports[asked++] ?? 'healthy' }),
    });
    await expect(start(runtime, { type: 'imageHealth' })).resolves.toBe('ready');
    expect(asked).toBeGreaterThanOrEqual(reports.length);
  });

  it.each([
    ['an image without a health check', { inspect: async () => ({ running: true }) }],
    ['a platform that cannot inspect', {}],
  ])('refuses %s before waiting, even next to a condition that holds', async (_, observed) => {
    const { runtime, calls } = platform(observed);
    const ready = { any: [exec('up'), { type: 'imageHealth' }] } as const;
    expect(await failure(start(runtime, ready))).toMatch(/health/);
    expect(calls).toMatchObject({ ran: [], removed: 1 });
  });
});

describe('a condition that could never work', () => {
  it.each([
    ['an empty group', { all: [] }],
    ['both kinds of group', { all: [exec('a')], any: [exec('b')] }],
    ['a condition that is also a group', { ...exec('a'), any: [exec('b')] }],
    ['an unknown type behind any', { any: [exec('a'), { type: 'ping' }] }],
    ['an unknown endpoint inside a group', { any: [exec('a'), { type: 'tcp', endpoint: 'no' }] }],
    ['a zero deadline', { all: [exec('a')], timeoutMs: 0 }],
    ['a log pattern that is text', { any: [exec('a'), { type: 'log', matches: 'up' }] }],
    ['a blank program', exec('  ')],
    ['a NUL in an argument', { type: 'exec', command: ['sh', 'a\0b'] }],
    ['a status below 100', { type: 'http', path: '/', status: 99 }],
    ['a status above 599', { type: 'http', path: '/', status: 600 }],
    ['a status that is not whole', { type: 'http', path: '/', status: 200.5 }],
    ['a path with a backslash', { type: 'http', path: '/\\other?token=hunter2' }],
    ['a path with a control character', { type: 'http', path: '/\t/other?token=hunter2' }],
    ['a path to another host', { type: 'http', path: '//[?token=hunter2' }],
  ])('is refused at declaration: %s', (_, ready) => {
    const declare = (): void => {
      Reflect.apply(container, undefined, [
        { image: 'x', endpoints: { url: { protocol: 'http', port: 80 } }, ready },
      ]);
    };
    expect(declare).toThrow(expect.objectContaining({ code: 'invalid_options' }));
    expect(declare).not.toThrow('hunter2');
  });
});

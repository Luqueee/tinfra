import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { http as installed } from 'tinfra/protocols';
import { http } from '../../../../src/protocols';
import { bindGenerated } from '../../../../src/protocols/clients/http/client/members';
import type { HttpClient } from '../../../../src/protocols/clients/http/client/types';
import { grpc } from '../../../../src/protocols/clients/rpc';
import { check } from '../../../../src/protocols/checks/public';
import { httpFaults, network } from '../../../../src/protocols/network';
import { open } from '../../../../src/runtime/environment';
import { fake } from '../../checks/fakes';
import { peer, reply, schema } from '../../clients/http/operation/fixtures';
import { get, serve } from '../../clients/rpc/status/server';

const ok = schema<unknown, true>((value) =>
  JSON.stringify(value) === '{"ok":true}' ? true : undefined,
);
const params = schema<{ readonly id: string }, { readonly id: string }>((value) =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
    ? { id: value.id }
    : undefined,
);
const contract = http.define({
  pay: {
    method: 'POST',
    path: '/pay/{id}',
    input: { path: params },
    responses: { 201: ok, 409: ok },
  },
});

type Client = HttpClient<typeof contract>;

/** Why the check rejected a call that was not accepted. */
const concluded = (run: () => unknown, signal?: AbortSignal): Promise<string> =>
  check.idempotency({ run, read: () => 1, verify: () => true, ...(signal && { signal }) }).then(
    (report) => report.verdict,
    (error: unknown) => String(error),
  );

const silent: Parameters<typeof peer>[0] = () => {};
const answers: Record<string, Parameters<typeof peer>[0]> = {
  conflict: (_, response) => reply(response, 409, '{"ok":true}'),
  failure: (_, response) => reply(response, 503),
  mismatch: (_, response) => reply(response, 201, '{"ok":"no"}'),
  large: (_, response) => reply(response, 201, `{"ok":"${'x'.repeat(2 * 1024 * 1024)}"}`),
  dropped: (request) => request.socket.destroy(),
  silent,
};

/** A caller that gives up while the call is in flight. */
const later = () => AbortSignal.timeout(100);

describe('checks with the HTTP client', () => {
  it.each([
    ['conflict', 'got 409'],
    ['failure', 'got 503'],
    ['mismatch', 'did not match its declared schema'],
    ['large', 'HTTP 201'],
    ['dropped', 'transport connection_lost'],
    ['silent', 'transport timeout'],
  ])('never passes a %s', async (answer, label) => {
    const server = await peer(answers[answer] ?? silent);
    try {
      const client = http.client({ baseUrl: server.url, contract });
      const said = await concluded(() =>
        client.pay.result({ path: { id: 'one' } }, { timeoutMs: 200 }),
      );
      expect(said).toContain(label);
    } finally {
      await server.close();
    }
  });

  it('names a closed port and a thrown bug', async () => {
    const server = await peer(() => {});
    await server.close();
    const client = http.client({ baseUrl: server.url, contract });
    await expect(concluded(() => client.pay.result({ path: { id: 'one' } }))).resolves.toContain(
      'transport connection_refused',
    );
    await expect(
      concluded(() => {
        throw new TypeError('a bug');
      }),
    ).resolves.toContain('threw');
  });

  it.each<[string, (url: string, signal: AbortSignal) => unknown, () => AbortSignal]>([
    [
      'a call',
      (baseUrl, signal) =>
        http.client({ baseUrl, contract }).pay.result({ path: { id: 'one' } }, { signal }),
      later,
    ],
    [
      'a raw request',
      (baseUrl, signal) => http.client({ baseUrl }).request('/pay/one', { signal }),
      later,
    ],
    [
      // The built package is a second copy, as another installation would be.
      'a call of another installed copy',
      (baseUrl, signal) =>
        installed.client({ baseUrl, contract }).pay.result({ path: { id: 'one' } }, { signal }),
      later,
    ],
    [
      'a call never sent',
      (baseUrl, signal) =>
        http.client({ baseUrl, contract }).pay.result({ path: { id: 'one' } }, { signal }),
      () => AbortSignal.abort(),
    ],
  ])('concludes nothing when the caller cancels %s', async (_, call, cancelling) => {
    const server = await peer(() => {});
    try {
      const signal = cancelling();
      await expect(concluded(() => call(server.url, signal))).resolves.toContain('incomplete');
    } finally {
      await server.close();
    }
  });
});

describe('`retryOnce` with the HTTP client', () => {
  it('is offered a name that does not resolve, which its replay clears', async () => {
    const server = await peer((_, response) => reply(response, 201, '{"ok":true}'));
    try {
      const real = http.client({ baseUrl: server.url, contract });
      // `.invalid` never resolves.
      const unknown = http.client({ baseUrl: 'http://tinfra.invalid', contract });
      const asked: unknown[] = [];
      let calls = 0;
      const report = await check.resilience({
        faults: fake({ on: () => ({ effect: 'failed' }) }).fault,
        // The healthy run, the broken one and its replay.
        run: () => (++calls === 2 ? unknown : real).pay.result({ path: { id: 'one' } }),
        read: () => 1,
        retryOnce: (attempt) => {
          asked.push(attempt.kind === 'transport' && attempt.error.code);
          return true;
        },
        verify: () => true,
      });
      expect(asked).toEqual(['dns']);
      expect(report.verdict).toBe('passed');
    } finally {
      await server.close();
    }
  });
});

const isClient = (value: unknown): value is Client =>
  typeof value === 'object' && value !== null && 'pay' in value;

/** The client of a contract that is read from the module that `tinfra generate` writes. */
async function generated(url: string): Promise<Client> {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-generated-'));
  try {
    await mkdir(join(root, 'contracts'));
    await writeFile(
      join(root, 'contracts', 'api.mjs'),
      `export const format = 1;
export const binding = 'api';
const ok = { '~standard': { version: 1, vendor: 'test', validate: (value) => ({ value }) } };
const pay = { method: 'POST', path: '/pay/{id}', input: { path: ok }, responses: { 201: ok, 409: ok } };
export default { format, binding, contract: { pay } };
`,
    );
    const create = bindGenerated();
    const client = await create({ url }, { binding: 'api', outputRoot: root });
    if (isClient(client)) return client;
    throw new Error('The generated client has no `pay`');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const handWritten = async (url: string): Promise<Client> => http.client({ baseUrl: url, contract });

describe.each([
  ['written', handWritten],
  ['generated', generated],
])('a lost reply and a %s client', (_kind, clientOf) => {
  /** A real server behind a network that loses the first reply, and a client that sends again. */
  async function lost(resend: number) {
    const seen: number[] = [];
    const server = await peer((_, response) => {
      seen.push(1);
      // The control, the lost call and the resend.
      reply(response, seen.length < 3 ? 201 : resend, '{"ok":true}');
    });
    const net = await open(network({ services: { api: server.url } }));
    try {
      const client = await clientOf(net.url.api);
      return await check.resilience({
        faults: httpFaults(net)
          .loseReply({
            method: 'POST',
            when: (request, { id }) => request.path.includes(id),
          })
          .once(),
        run: ({ id }) => client.pay.result({ path: { id } }),
        read: () => 1,
        retryOnce: (attempt) => attempt.kind === 'transport',
        verify: () => true,
      });
    } finally {
      await net[Symbol.asyncDispose]();
      await server.close();
    }
  }

  it('is recovered by the resend', async () => {
    await expect(lost(201)).resolves.toMatchObject({ verdict: 'passed', injections: 1 });
  });

  it('is not recovered by a refused resend', async () => {
    await expect(lost(409)).rejects.toThrow('the client did not recover: its last attempt got 409');
  });
});

describe('checks with the gRPC client', () => {
  it.each([
    ['unavailable', 'got gRPC UNAVAILABLE'],
    ['not-found', 'got gRPC NOT_FOUND'],
    ['deadline', 'got gRPC DEADLINE_EXCEEDED'],
    ['cancelled', 'got gRPC CANCELLED'],
    ['quota', 'got gRPC RESOURCE_EXHAUSTED'],
    ['quota-bare', 'got gRPC RESOURCE_EXHAUSTED'],
    ['big', 'got gRPC RESOURCE_EXHAUSTED'],
    ['hang', 'transport timeout'],
  ])('never passes %s', async (command, label) => {
    const server = await serve();
    try {
      await using client = grpc.client({
        baseUrl: server.address,
        security: { kind: 'insecure' },
      });
      const said = await concluded(() => client.bind(get).result({ command }, { timeoutMs: 200 }));
      expect(said).toContain(label);
    } finally {
      await server.close();
    }
  });
});

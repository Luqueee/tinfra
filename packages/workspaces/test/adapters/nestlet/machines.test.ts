import type { NestletClientOptions } from 'nestlet';
import { expect, it, vi } from 'vitest';
import { TinfraError } from 'tinfra';
import { NestletCapabilityError, nestlet } from '../../../src';

const host: NestletClientOptions = {
  host: {
    executable: '/bin/host',
    assets: { kernel: '/k', initramfs: '/i', bootImage: '/b', blankDisk: '/d', cacheDir: '/c' },
    backend: { kind: 'qemu' },
    images: { http: '/oci' },
  },
};

const calls: string[] = [];
let capabilities = { natNetwork: true, tcpForward: true };

vi.mock('nestlet', () => ({
  Network: { nat: () => 'nat' },
  createNestletClient: () => ({
    close: async () => void calls.push('close'),
    machines: {
      negotiate: async () => capabilities,
      createMachine: async (options: unknown) => {
        calls.push(`create ${JSON.stringify(options)}`);
        return {
          forward: { address: '127.0.0.1', port: 4000, guestPort: 8080 },
          startWorkload: async (workload: unknown) => {
            calls.push(`workload ${JSON.stringify(workload)}`);
            return { state: 'running' };
          },
          destroy: async () => void calls.push('destroy'),
        };
      },
    },
  }),
}));

const spec = { imageId: 'http', argv: ['/app'], guestTcpPort: 8080, env: { A: 'b' } };

it('starts a NAT machine with a forward, serves its loopback port and destroys it', async () => {
  const connection = await nestlet(host).connect();
  const instance = await connection.acquire(spec, { signal: new AbortController().signal });
  expect(await instance.ready({ signal: new AbortController().signal })).toEqual({
    url: 'http://127.0.0.1:4000',
  });
  await instance.release();
  await connection.close();
  expect(calls).toEqual([
    'create {"configuredImageId":"http","network":"nat","guestTcpPort":8080}',
    'workload {"argv":["/app"],"env":[{"key":"A","value":"b"}]}',
    'destroy',
    'close',
  ]);
});

it('runs the image default command without argv', async () => {
  calls.length = 0;
  const connection = await nestlet(host).connect();
  await connection.acquire(
    { imageId: 'http', guestTcpPort: 80 },
    { signal: new AbortController().signal },
  );
  expect(calls[1]).toBe('workload {"imageDefault":true,"env":[]}');
});

it('names the capability a host lacks and starts nothing', async () => {
  calls.length = 0;
  capabilities = { natNetwork: true, tcpForward: false };
  const connection = await nestlet(host).connect();
  const failure = await connection
    .acquire(spec, { signal: new AbortController().signal })
    .catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(NestletCapabilityError);
  expect(failure).toMatchObject({ code: 'unsupported_capability', capability: 'tcp_forward' });
  expect(NestletCapabilityError.is(failure)).toBe(true);
  expect(TinfraError.is(failure)).toBe(true);
  expect(calls).toEqual([]);
});

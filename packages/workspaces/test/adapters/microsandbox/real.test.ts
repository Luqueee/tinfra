import { accessSync, constants } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { microsandbox, runWorkspaceRuntimeConformance } from '../../../src';

/**
 * Real microVMs: they need hardware virtualization, so the suite is skipped without `/dev/kvm`
 * (and on hosts that are not Linux). The first run also pulls the image.
 */
const virtualized = (() => {
  try {
    accessSync('/dev/kvm', constants.R_OK | constants.W_OK);
    return process.platform === 'linux';
  } catch {
    return false;
  }
})();

const minute = 60_000;
const runtime = microsandbox();
const spec = {
  image: 'busybox:1.36',
  command: ['sh', '-c', 'mkdir /www && echo ok > /www/index.html && httpd -f -p 8080 -h /www'],
  port: 8080,
};

async function leftovers(): Promise<string[]> {
  // Loaded here so that a host without the native addon still skips the suite.
  const { Sandbox } = await import('microsandbox');
  const { sandboxes } = await Sandbox.list();
  return sandboxes.map(({ name }) => name).filter((name) => name.startsWith('tinfra-'));
}

describe.skipIf(!virtualized)('real microVMs', () => {
  for (const check of runWorkspaceRuntimeConformance(runtime, { spec }))
    it(check.name, () => check.run(), 5 * minute);

  it(
    'serves HTTP on the endpoint while held and leaves no microVM after the release',
    async () => {
      const connection = await runtime.connect();
      const instance = await connection.acquire(spec, { signal: AbortSignal.timeout(5 * minute) });
      try {
        const { url } = await instance.ready({ signal: AbortSignal.timeout(minute) });
        await vi.waitFor(
          async () => {
            const response = await fetch(url);
            expect(response.status).toBe(200);
            expect(await response.text()).toBe('ok\n');
          },
          { timeout: minute, interval: 250 },
        );
        expect(await leftovers()).toHaveLength(1);
      } finally {
        await instance.release();
        await connection.close();
      }
      expect(await leftovers()).toEqual([]);
    },
    5 * minute,
  );

  it('removes every microVM the suite created', async () => {
    expect(await leftovers()).toEqual([]);
  });
});

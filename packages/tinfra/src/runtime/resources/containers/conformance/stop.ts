import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ContainerConformanceCheck, ContainerRuntime, ContainerSpec } from '../model';

/** Says when it is up and, told to stop, writes what it had left before it exits. */
const cooperative =
  "trap 'echo flushed > /mnt/out/stopped; exit 0' TERM; echo ready > /mnt/out/ready; while :; do sleep 0.1; done";

async function written(path: string, waitMs: number): Promise<string | undefined> {
  for (const until = performance.now() + waitMs; ; await sleep(50)) {
    const text = await readFile(path, 'utf8').catch(() => undefined);
    if (text?.trim() || performance.now() >= until) return text?.trim();
  }
}

/** Runs a container and removes it under `signal`; resolves with how long the removal took. */
async function removed(
  runtime: ContainerRuntime,
  spec: Omit<ContainerSpec, 'labels' | 'ports'>,
  signal: AbortSignal,
  whileUp: () => Promise<void> = async () => {},
): Promise<number> {
  const label = { key: 'tinfra.conformance', value: randomUUID() };
  const container = await runtime.run(
    { ...spec, ports: [], labels: { [label.key]: label.value } },
    { signal: new AbortController().signal },
  );
  let removing = 0;
  try {
    await whileUp();
  } finally {
    removing = performance.now();
    await container.remove({ signal });
  }
  const took = performance.now() - removing;
  if ((await runtime.listByLabel(label)).length !== 0) throw new Error('Container was not removed');
  return took;
}

/** A stop is seen from outside: what the container writes on `SIGTERM` reaches a bind. */
async function flushesBeforeRemoval(runtime: ContainerRuntime, image: string): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-conformance-'));
  try {
    const spec = {
      image,
      mounts: [{ type: 'bind' as const, source: dir, target: '/mnt/out' }],
      command: ['sh', '-c', cooperative],
      stopTimeoutMs: 10_000,
    };
    await removed(runtime, spec, new AbortController().signal, async () => {
      if (!(await written(join(dir, 'ready'), 10_000)))
        throw new Error('The container did not write to its bind');
    });
    if ((await written(join(dir, 'stopped'), 0)) !== 'flushed')
      throw new Error('The container was removed before it could stop by itself');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function removesAtOnceWhenAborted(runtime: ContainerRuntime, image: string): Promise<void> {
  // As the first process of its container, `sleep` ignores the stop signal.
  const spec = { image, command: ['sleep', '60'], stopTimeoutMs: 30_000 };
  const took = await removed(runtime, spec, AbortSignal.abort(new Error('conformance deadline')));
  if (took >= 30_000) throw new Error('An aborted removal still waited out the stop grace');
}

/** Removal stops gracefully within the grace, and at once when its signal has aborted. */
export function stopCheck(runtime: ContainerRuntime, image: string): ContainerConformanceCheck {
  return {
    name: 'removal stops gracefully, or at once when aborted',
    async run() {
      await flushesBeforeRemoval(runtime, image);
      await removesAtOnceWhenAborted(runtime, image);
    },
  };
}

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ContainerConformanceCheck, ContainerRuntime, RunningContainer } from '../model';

const signal = new AbortController().signal;

async function within(ms: number, holds: () => Promise<boolean>, what: string): Promise<void> {
  for (const deadline = Date.now() + ms; Date.now() < deadline; await sleep(100))
    if (await holds()) return;
  throw new Error(what);
}

const sinceStart = (container: RunningContainer) => container.logs({ sinceStart: true });

/** Each start of the container writes its own number, `tinfra-run-1` the first time. */
const numbered = 'echo >>/tmp/runs; echo tinfra-run-$(wc -l </tmp/runs); exec sleep 60';

async function observed(
  runtime: ContainerRuntime,
  image: string,
  use: (container: RunningContainer) => Promise<void>,
): Promise<void> {
  const command = ['sh', '-c', numbered];
  const spec = { image, pull: 'never' as const, labels: {}, ports: [], command, stopTimeoutMs: 0 };
  const container = await runtime.run(spec, { signal });
  try {
    await within(
      10_000,
      async () => (await sinceStart(container)).includes('tinfra-run-1'),
      'The logs did not hold what the container wrote at its start',
    );
    await use(container);
  } finally {
    await container.remove({ signal });
  }
}

const inspected = (container: RunningContainer) => container.inspect?.({ signal });

async function forgetsEarlierRuns(
  container: RunningContainer,
  restart: ((id: string) => Promise<void>) | undefined,
): Promise<void> {
  if (!restart) return;
  const before = await inspected(container);
  await restart(container.id);
  await within(
    10_000,
    async () => (await sinceStart(container)).includes('tinfra-run-2'),
    'The logs since the last start did not hold what the restarted container wrote',
  );
  if ((await sinceStart(container)).includes('tinfra-run-1'))
    throw new Error('The logs since the last start held an earlier run');
  const after = await inspected(container);
  if (after && (after.startedAt === undefined || after.startedAt === before?.startedAt))
    throw new Error('A restart was not reported as another start');
}

/** Without `inspect` there is nothing to check: the platform refuses `imageHealth`. */
async function reportsHealth(container: RunningContainer): Promise<void> {
  if (!container.inspect) return;
  await within(
    20_000,
    async () => (await container.inspect?.({ signal }))?.health === 'healthy',
    'A healthy image health check was not reported',
  );
}

async function reportsState(container: RunningContainer): Promise<void> {
  if (!container.inspect) return;
  const state = await container.inspect({ signal });
  if (!state.running || state.health !== undefined)
    throw new Error('Expected a running container without a health check');
  await container.remove({ signal });
  if ((await container.inspect({ signal })).running)
    throw new Error('A removed container was reported as running');
}

/** What readiness reads of a started container: its early output, its state and its health. */
export function observationCheck(
  runtime: ContainerRuntime,
  image: string,
  restart?: (id: string) => Promise<void>,
): ContainerConformanceCheck {
  return {
    name: 'early logs, running state and image health',
    async run() {
      const dir = await mkdtemp(join(tmpdir(), 'tinfra-health-'));
      try {
        const dockerfile = `FROM ${image}\nHEALTHCHECK --interval=1s CMD true\n`;
        await writeFile(join(dir, 'Dockerfile'), dockerfile);
        const healthy = await runtime.build({ context: dir }, { signal });
        await observed(runtime, healthy, async (container) => {
          await reportsHealth(container);
          await forgetsEarlierRuns(container, restart);
        });
        // Built from the plain image too, so that it is present without pulling.
        await writeFile(join(dir, 'Dockerfile'), `FROM ${image}\n`);
        const plain = await runtime.build({ context: dir }, { signal });
        await observed(runtime, plain, reportsState);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

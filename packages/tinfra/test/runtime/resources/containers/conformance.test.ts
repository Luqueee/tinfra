import { createServer, type Server } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runContainerConformance, splitMounts } from '../../../../src/runtime/resources/containers';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';

/** Which of the host options the fake runtime pretends not to know. */
type Ignored =
  | 'binds'
  | 'readOnly'
  | 'volumes'
  | 'capabilities'
  | 'network'
  | 'hostPorts'
  | 'grace'
  | 'deadline';

const defaultCapabilities = 'a80425fb';

type Ignores = readonly Ignored[];
const bindAt = (spec: ContainerSpec, target: string) =>
  splitMounts(spec).binds.find((mount) => mount.target === target);
const volumeAt = (spec: ContainerSpec, target: string) =>
  splitMounts(spec).volumes.includes(target);
const honours = (ignored: Ignores, option: Ignored) => !ignored.includes(option);

async function capabilities(spec: ContainerSpec, ignored: Ignores) {
  const onlyBinding = spec.capDrop?.includes('ALL') && spec.capAdd?.includes('NET_BIND_SERVICE');
  const mask =
    onlyBinding && honours(ignored, 'capabilities') ? '0000000000000400' : defaultCapabilities;
  return { exitCode: 0, stdout: `CapEff:\t${mask}\n` };
}

/** Answers the commands of the host option checks the way a container with `spec` would. */
async function execOf(spec: ContainerSpec, ignored: Ignores, command: readonly string[]) {
  const seed = async (target: string) => {
    const bind = bindAt(spec, target);
    const shown = bind && honours(ignored, 'binds') ? await readFile(bind.source, 'utf8') : '';
    return { exitCode: 0, stdout: shown };
  };
  const answers: Record<string, () => Promise<{ exitCode: number; stdout: string }>> = {
    'cat /mnt/seed': () => seed('/mnt/seed'),
    'cat /mnt/again': () => seed('/mnt/again'),
    'write seed': async () => ({
      exitCode: bindAt(spec, '/mnt/seed')?.readOnly && honours(ignored, 'readOnly') ? 1 : 0,
      stdout: '',
    }),
    'grep  /vol ': async () => ({
      exitCode: volumeAt(spec, '/vol') && honours(ignored, 'volumes') ? 0 : 1,
      stdout: '',
    }),
    'grep CapEff': () => capabilities(spec, ignored),
  };
  const key = command[2]?.includes('/mnt/seed') ? 'write seed' : command.slice(0, 2).join(' ');
  return (await answers[key]?.()) ?? null;
}

/** A cooperative process behind the writable bind of the graceful stop check. */
async function writeOut(spec: ContainerSpec, name: string, text: string): Promise<void> {
  const out = bindAt(spec, '/mnt/out');
  if (out) await writeFile(join(out.source, name), text);
}

/** What a platform refuses before it creates a container. */
function refuse(spec: ContainerSpec, ignored: Ignores): void {
  if (spec.pull === 'never' && spec.image !== 'tinfra-build:fake')
    throw new Error(`Image ${spec.image} is missing`);
  if (spec.network === 'host' && spec.ports.length > 0 && honours(ignored, 'hostPorts'))
    throw new Error('Ports cannot be published on the host network');
}

/** Nothing is published on the host network; otherwise the pinned port, or a stand-in. */
function publishedPorts(spec: ContainerSpec, pinned: number | undefined, port: number) {
  return spec.network === 'host' ? {} : { 8080: pinned ?? port };
}

/**
 * On the host network the container serves its token on a port of the host itself. A `stranger`
 * is another process that took the same port and answers something else.
 */
async function listenOnHost(
  spec: ContainerSpec,
  ignored: Ignores,
  listeners: Set<Server>,
  stranger: boolean,
) {
  const command = spec.command?.join(' ') ?? '';
  const port = /-p (\d+)/.exec(command)?.[1];
  const token = /echo (\S+) >/.exec(command)?.[1];
  const onHost = spec.network === 'host' && honours(ignored, 'network');
  if (!port || !token || !(onHost || stranger)) return;
  const listener = createServer((_, response) => response.end(onHost ? `${token}\n` : 'other'));
  listeners.add(listener);
  await new Promise<void>((resolve) => listener.listen(Number(port), '127.0.0.1', resolve));
}

function fake(
  port: number,
  options: {
    ignoreLabels?: boolean;
    leak?: boolean;
    ignorePinned?: boolean;
    ignored?: readonly Ignored[];
    stranger?: boolean;
  } = {},
): ContainerRuntime {
  const containers = new Map<string, string>();
  const ignored = options.ignored ?? [];
  const listeners = new Set<Server>();
  return {
    async run(spec, { signal }) {
      refuse(spec, ignored);
      const id = 'container';
      const label = spec.labels['tinfra.conformance'] ?? '';
      containers.set(id, label);
      await Promise.resolve();
      if (signal.aborted) {
        if (!options.leak) containers.delete(id);
        throw signal.reason;
      }
      await listenOnHost(spec, ignored, listeners, options.stranger ?? false);
      await writeOut(spec, 'ready', 'ready\n');
      return {
        id,
        host: '127.0.0.1',
        ports: publishedPorts(
          spec,
          options.ignorePinned ? undefined : spec.hostPorts?.[8080],
          port,
        ),
        async exec(command) {
          const answered = await execOf(spec, ignored, command);
          if (answered) return answered;
          if (command[0] === 'find')
            return { exitCode: 0, stdout: '/ctx/Dockerfile\n/ctx/keep.txt\n/ctx/sub/keep.txt\n' };
          return { exitCode: 7, stdout: 'conformance' };
        },
        async logs() {
          return spec.command?.join(' ').includes('tinfra-run') ? 'tinfra-run-1\n' : '';
        },
        async remove(release) {
          if (!honours(ignored, 'deadline')) release.signal.throwIfAborted();
          if (!release.signal.aborted && honours(ignored, 'grace'))
            await writeOut(spec, 'stopped', 'flushed\n');
          containers.delete(id);
          for (const listener of listeners) {
            listeners.delete(listener);
            await new Promise<void>((resolve) => listener.close(() => resolve()));
          }
        },
      };
    },
    async build({ context }) {
      if ((await readFile(join(context, 'Dockerfile'), 'utf8')).includes('exit 1'))
        throw new Error('Docker build failed\ntinfra-build-marker');
      return 'tinfra-build:fake';
    },
    async list(key) {
      return options.ignoreLabels
        ? []
        : [...containers].map(([id, value]) => ({
            id,
            value: key === 'tinfra.conformance' ? value : '',
          }));
    },
    async removeAll(ids) {
      for (const id of ids) containers.delete(id);
    },
    async listByLabel(label) {
      return options.ignoreLabels
        ? []
        : [...containers].filter(([, value]) => value === label.value).map(([id]) => id);
    },
  };
}

/** The restart check against a runtime that does or does not honour `sinceStart`. */
const restarting = (honoured: boolean) => {
  let starts = 1;
  const base = fake(1);
  const runtime: ContainerRuntime = {
    ...base,
    run: async (...args) => {
      // Each new container has had one start; only the restarted one counts more.
      starts = 1;
      return {
        ...(await base.run(...args)),
        logs: async (options) =>
          honoured && options?.sinceStart
            ? `tinfra-run-${starts}\n`
            : Array.from({ length: starts }, (_, n) => `tinfra-run-${n + 1}\n`).join(''),
      };
    },
  };
  const restart = async () => void (starts += 1);
  const check = runContainerConformance(runtime, { restart }).at(-1);
  if (!check) throw new Error('Missing check');
  return check.run();
};

describe('container conformance', () => {
  it('passes a conforming runtime and catches ignored labels', async () => {
    const server = createServer((_, response) => response.end());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('No server port');
      for (const check of runContainerConformance(fake(address.port))) await check.run();
      const check = runContainerConformance(fake(address.port, { ignoreLabels: true }))[0];
      if (!check) throw new Error('Missing check');
      await expect(check.run()).rejects.toThrow('label was not applied');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('asks a restarted container only for what its last start wrote', async () => {
    await restarting(true);
    await expect(restarting(false)).rejects.toThrow('held an earlier run');
  });

  it('catches leaked containers after abort', async () => {
    const check = runContainerConformance(fake(1, { leak: true }))[1];
    if (!check) throw new Error('Missing check');
    await expect(check.run()).rejects.toThrow('leaked');
  });

  it('catches a runtime that ignores a pinned host port', async () => {
    const check = runContainerConformance(fake(1, { ignorePinned: true }))[2];
    if (!check) throw new Error('Missing check');
    await expect(check.run()).rejects.toThrow('Expected pinned host port');
  });

  it('is not fooled by another process answering on the port it picked', async () => {
    const checks = runContainerConformance(fake(1, { ignored: ['network'], stranger: true }));
    const check = checks.find(({ name }) => name === 'host network');
    if (!check) throw new Error('Missing check');
    await expect(check.run()).rejects.toThrow('not on the host network');
  }, 30_000);

  it.each([
    ['binds', 'did not show the host file'],
    ['readOnly', 'read-only bind was writable'],
    ['volumes', 'volume was not mounted'],
    ['capabilities', 'Expected only NET_BIND_SERVICE'],
    ['network', 'not on the host network'],
    ['hostPorts', 'Ports on the host network were accepted'],
    ['grace', 'removed before it could stop by itself'],
    ['deadline', 'conformance deadline'],
  ] as const)(
    'catches a runtime that ignores %s',
    async (ignoredOption, message) => {
      const checks = runContainerConformance(fake(1, { ignored: [ignoredOption] }));
      const of: Partial<Record<Ignored, string>> = {
        network: 'host network',
        hostPorts: 'host network',
        grace: 'removal stops gracefully, or at once when aborted',
        deadline: 'removal stops gracefully, or at once when aborted',
      };
      const name = of[ignoredOption] ?? 'binds, anonymous volumes and capabilities';
      const check = checks.find((candidate) => candidate.name === name);
      if (!check) throw new Error('Missing check');
      await expect(check.run()).rejects.toThrow(message);
    },
    30_000,
  );
});

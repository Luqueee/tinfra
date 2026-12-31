import { connect } from 'node:net';
import type { Socket } from 'node:net';
import { failStart } from '../../../../runtime/resources/containers';
import type { ContainerRuntime } from '../../../../runtime/resources/containers';

/** The container label the engine puts on everything it starts, and the reaper watches. */
export const processLabel = 'tinfra.process';

const image = 'testcontainers/ryuk:0.14.0';

/** The connection failed before the reaper answered: it is probably not listening yet. */
class NotReady extends Error {}

interface Settle {
  readonly resolve: () => void;
  readonly reject: (cause: Error) => void;
}

function talk(socket: Socket, label: string, signal: AbortSignal, settle: Settle) {
  let answer = '';
  let registered = false;
  let socketError = false;
  const fail = (cause: unknown) => {
    signal.removeEventListener('abort', abort);
    socket.destroy();
    settle.reject(cause instanceof Error ? cause : new Error(String(cause)));
  };
  const abort = () => fail(signal.reason);
  socket.on('error', (cause) => {
    if (!registered) return fail(new NotReady('The reaper is not reachable', { cause }));
    socketError = true;
    process.emitWarning(`The reaper connection failed: ${cause.message}`);
  });
  socket.once('close', () => {
    if (!registered) return fail(new NotReady('The reaper closed the connection'));
    if (!socketError) process.emitWarning('The reaper connection closed unexpectedly');
  });
  if (signal.aborted) return abort();
  signal.addEventListener('abort', abort, { once: true });
  socket.once('connect', () => socket.write(`label=${label}\r\n`));
  socket.on('data', (data: Buffer) => {
    if (answer.length + data.length > 1024)
      return fail(new Error('The reaper answer exceeded 1024 bytes'));
    answer += String(data);
    const end = answer.indexOf('\n');
    if (end < 0) return;
    if (answer.slice(0, end).trim() !== 'ACK')
      return fail(new Error(`The reaper answered ${JSON.stringify(answer)}`));
    registered = true;
    signal.removeEventListener('abort', abort);
    socket.removeAllListeners('data');
    // Open for the whole life of the process, but never what keeps it from exiting.
    socket.unref();
    settle.resolve();
  });
}

function attempt(host: string, port: number, label: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    talk(connect(port, host), label, signal, { resolve, reject });
  });
}

function pause(ms: number) {
  return new Promise((done) => setTimeout(done, ms));
}

/** The published port accepts connections a moment before the reaper inside listens: retry. */
async function acknowledge(
  host: string,
  port: number,
  label: string,
  signal: AbortSignal,
): Promise<void> {
  const failure = await attempt(host, port, label, signal).then(
    () => undefined,
    (error: Error) => error,
  );
  if (failure === undefined) return;
  signal.throwIfAborted();
  if (!(failure instanceof NotReady)) throw failure;
  await pause(100);
  return acknowledge(host, port, label, signal);
}

/**
 * Starts a reaper container and registers `tinfra.process=<process>` with it.
 *
 * The reaper removes every container with that label once the connection this opens is gone,
 * which the operating system closes when the process dies for any reason, `kill -9` included.
 *
 * @param runtime - Starts the reaper container, which is not labelled, so it is not its own target.
 * @param options - `socket`: the Docker socket of the host to mount; `process`: the id to watch.
 * @returns Once the reaper acknowledged the label; containers started afterwards are covered.
 * @throws If the reaper cannot start or does not acknowledge; its container is removed first.
 */
export async function startReaper(
  runtime: ContainerRuntime,
  options: { readonly socket: string; readonly process: string; readonly signal: AbortSignal },
): Promise<void> {
  const { signal } = options;
  const reaper = await runtime.run(
    {
      image,
      ports: [8080],
      mounts: [{ type: 'bind', source: options.socket, target: '/var/run/docker.sock' }],
      env: { RYUK_RECONNECTION_TIMEOUT: '5s' },
      autoRemove: true,
      labels: { 'tinfra.reaper': '1' },
    },
    { signal },
  );
  try {
    const port = reaper.ports[8080];
    if (port === undefined) throw new Error('The reaper did not publish its port');
    await acknowledge(reaper.host, port, `${processLabel}=${options.process}`, signal);
  } catch (error) {
    await failStart(error, () =>
      runtime.removeAll([reaper.id], { signal: AbortSignal.timeout(10_000) }),
    );
  }
}

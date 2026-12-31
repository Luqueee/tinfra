import { Effect } from 'effect';
import { httpReady, tcpOpen, waitUntil } from '../../runtime/resources/providers';
import type { Attempt } from '../../runtime/resources/providers';
import { settle } from '../../runtime/resources/processes';
import type { PrivateChild } from '../../runtime/resources/processes';
import type { ComponentReady, ComponentResourceConfig } from './model';
import { protocolVersion } from './protocol';
import type { ChildMessage, Replies } from './protocol';

/** A component process being started, and how to stop it. */
export interface Starting {
  readonly config: ComponentResourceConfig;
  readonly names: readonly string[];
  readonly child: PrivateChild;
  readonly replies: Replies;
  stop(): Promise<void>;
  /** Removes input and output values from text the process wrote. */
  readonly redact: (text: string) => string;
}

const handshakeMs = 30_000;
const loopback = ['127.0.0.1', '[::1]', 'localhost'];

const failure = (error: unknown) => error;

/** The child's one message; one still in the pipe when the process ended counts. */
async function reply(starting: Starting, timeoutMs: number, signal: AbortSignal) {
  const { child, replies } = starting;
  const first = await settle(
    Effect.tryPromise({
      try: () => Promise.race([replies.message, replies.violation, child.stopped]),
      catch: failure,
    }).pipe(
      Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () => Effect.fail(new Error(`it did not report within ${timeoutMs} ms`)),
      }),
    ),
    signal,
  );
  if (!(first instanceof Error)) return first;
  await starting.stop();
  const late = replies.received();
  if (late) return late;
  throw first;
}

/** A failure before the entry was loaded carries no version. */
function checkVersion({ type, protocol }: ChildMessage) {
  if (protocol === protocolVersion || (type === 'failed' && protocol === undefined)) return;
  throw new Error(
    `its entry speaks component protocol ${JSON.stringify(protocol ?? null)}, Tinfra speaks ${protocolVersion}`,
  );
}

function outputsOf(message: ChildMessage, { names, redact }: Starting) {
  checkVersion(message);
  if (message.type === 'failed') throw new Error(`it failed to start: ${redact(message.message)}`);
  const { outputs } = message;
  const missing = names.find((name) => !Object.hasOwn(outputs, name));
  if (missing !== undefined) throw new Error(`it did not report the output "${missing}"`);
  const extra = Object.keys(outputs).find((name) => !names.includes(name));
  if (extra !== undefined)
    throw new Error(`it reported the undeclared output "${redact(extra.slice(0, 100))}"`);
  const url = outputs['url'];
  if (url !== undefined && !(URL.canParse(url) && loopback.includes(new URL(url).hostname)))
    throw new Error('its output "url" does not point at loopback');
  return outputs;
}

function connects(value: string): Attempt {
  const url = new URL(value);
  if (!url.port) throw new Error('tcp readiness needs a port in the output "url"');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return (signal) => tcpOpen(host, Number(url.port), signal);
}

function answers(value: string, ready: Extract<ComponentReady, { type: 'http' }>): Attempt {
  const url = new URL(value);
  if (!/^https?:$/.test(url.protocol)) throw new Error('http readiness needs an http output "url"');
  return (signal) => httpReady(url.origin, ready, signal);
}

function attemptOf(ready: ComponentReady, outputs: Readonly<Record<string, string>>): Attempt {
  if (ready.type === 'tcp') return connects(outputs['url'] ?? '');
  if (ready.type === 'http') return answers(outputs['url'] ?? '', ready);
  return async (signal) => {
    try {
      return (await ready.probe(outputs, { signal })) || 'probe returned false';
    } catch (error) {
      if (signal.aborted) throw error;
      // Its message is not shown: it may hold an output.
      return 'probe threw';
    }
  };
}

/** Waits for the message and for the endpoint; `outputs` receives what the child reported. */
export async function awaitReady(
  starting: Starting,
  outputs: Record<string, string>,
  signal: AbortSignal,
): Promise<void> {
  const { config, child, replies } = starting;
  const { ready } = config;
  const timeoutMs = ready.timeoutMs ?? 30_000;
  const deadline = Date.now() + timeoutMs;
  const message = await reply(starting, Math.min(timeoutMs, handshakeMs), signal);
  Object.assign(outputs, outputsOf(message, starting));
  const lost = Effect.tryPromise({
    try: () =>
      Promise.race([
        replies.violation,
        child.stopped.then((error) => {
          throw error;
        }),
      ]),
    catch: failure,
  });
  const probe = waitUntil(attemptOf(ready, { ...outputs }), {
    what: 'its endpoint',
    timeoutMs: Math.max(0, deadline - Date.now()),
    displayTimeoutMs: timeoutMs,
    probe: ready.type,
    intervalMs: 50,
  });
  await settle(Effect.raceFirst(probe, lost), signal);
}

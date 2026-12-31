import { Effect } from 'effect';
import { TinfraError } from '../../runtime/errors';
import { awaitReady, httpReady, probeAttempt, tcpOpen } from '../../runtime/resources/providers';
import type { Attempt, Observation } from '../../runtime/resources/providers';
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

type Leaf = Extract<ComponentReady, { readonly type: string }>;

const silent = (timeoutMs: number) => new Error(`it did not report within ${timeoutMs} ms`);

/** The child's one message; one still in the pipe when the process ended counts. */
function reply(starting: Starting) {
  const { child, replies } = starting;
  return Effect.tryPromise({
    try: () => Promise.race([replies.message, replies.violation, child.stopped]),
    catch: failure,
  }).pipe(
    Effect.timeoutOrElse({
      duration: handshakeMs,
      orElse: () => Effect.fail(silent(handshakeMs)),
    }),
    Effect.flatMap((first) => {
      if (!(first instanceof Error)) return Effect.succeed(first);
      return Effect.tryPromise({
        try: async () => {
          await starting.stop();
          const late = replies.received();
          if (late) return late;
          throw first;
        },
        catch: failure,
      });
    }),
  );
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

function answers(value: string, ready: Extract<Leaf, { type: 'http' }>): Attempt {
  const url = new URL(value);
  if (!/^https?:$/.test(url.protocol)) throw new Error('http readiness needs an http output "url"');
  return (signal) => httpReady(url.origin, ready, signal);
}

function attemptOf(leaf: Leaf, outputs: Readonly<Record<string, string>>): Attempt {
  if (leaf.type === 'tcp') return connects(outputs['url'] ?? '');
  if (leaf.type === 'http') return answers(outputs['url'] ?? '', leaf);
  return probeAttempt(leaf, outputs);
}

/** The conditions are set up before the child reports, so each reads the outputs when first asked. */
function observe(leaf: Leaf, outputs: Readonly<Record<string, string>>): Observation {
  let attempt: Attempt | undefined;
  return { attempt: (signal) => (attempt ??= attemptOf(leaf, { ...outputs }))(signal) };
}

/** Waits for the child's message and puts what it reports into `outputs`. */
function report(starting: Starting, outputs: Record<string, string>) {
  return reply(starting).pipe(
    Effect.flatMap((message) =>
      Effect.try({
        try: () => {
          Object.assign(outputs, outputsOf(message, starting));
        },
        catch: failure,
      }),
    ),
  );
}

/** Fails when the process can no longer become ready. */
function lost({ child, replies }: Starting) {
  return Effect.tryPromise({
    try: () =>
      Promise.race([
        replies.violation,
        child.stopped.then((error) => {
          throw error;
        }),
      ]),
    catch: failure,
  });
}

/** Waits for the message and for the conditions; `outputs` receives what the child reported. */
export async function awaitComponent(
  starting: Starting,
  outputs: Record<string, string>,
  signal: AbortSignal,
): Promise<void> {
  const { ready } = starting.config;
  const timeoutMs = ready.timeoutMs ?? 30_000;
  const wait = awaitReady(ready, (leaf) => observe(leaf, outputs), {
    what: 'its endpoint',
    timeoutMs,
    intervalMs: 50,
    // The deadline covers the message too.
    around: (conditions) =>
      report(starting, outputs).pipe(Effect.andThen(Effect.raceFirst(conditions, lost(starting)))),
  });
  const explained = Effect.mapError(wait, (error) => {
    const late = error instanceof TinfraError && error.code === 'timeout';
    return late && !starting.replies.received() ? silent(timeoutMs) : error;
  });
  await settle(explained, signal);
}

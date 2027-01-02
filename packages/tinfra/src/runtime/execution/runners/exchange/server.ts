import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { Effect, Option } from 'effect';
import { TinfraError } from '../../../errors';
import type { CloseOptions, SessionOutputs } from '../../../environment/types';
import { maxBodyBytes, readReport, readRequest, readWatch, routes, version } from './protocol';
import type { Reported } from './protocol';

/** What a host serves. `close` releases it and rejects what is still being acquired. */
export interface Source {
  acquire(names: readonly string[]): Promise<SessionOutputs>;
  /** Tells once about a shared resource that died; returns how to stop listening. */
  onDeath(tell: (cause: unknown) => void): () => void;
  close(options?: CloseOptions): Promise<void>;
}

/** What the workers told about their test files. */
export interface Reports {
  readonly failures: readonly Reported[];
  /** Some file opened and never said that it closed. */
  readonly unclosed: boolean;
}

export interface Served extends AsyncDisposable {
  reports(): Reports;
  /** All a worker needs, and a secret: never log it or put it in the environment of an application. */
  readonly connection: string;
  /** Ends the run: the token expires at once, then the source closes. Same result when repeated. */
  close(options?: CloseOptions): Promise<void>;
}

/** Ends the response of one request with its reply. */
type Reply = (result: object) => void;

interface Run {
  readonly id: string;
  readonly authorization: Buffer;
  readonly source: Source;
  /** The workers that wait to be told that the run failed. */
  readonly watching: Set<Reply>;
  readonly failures: Reported[];
  readonly open: Set<string>;
  expired: boolean;
}

function authorized({ expired, authorization }: Run, header = ''): boolean {
  const received = Buffer.from(header);
  return (
    !expired && received.length === authorization.length && timingSafeEqual(received, authorization)
  );
}

/** The body as text; `undefined` past the limit. */
async function bodyOf(incoming: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of incoming) {
    if (!Buffer.isBuffer(chunk)) return undefined;
    size += chunk.length;
    if (size > maxBodyBytes) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function refuse(response: ServerResponse, status: number): void {
  response.writeHead(status, { connection: 'close' });
  response.end();
}

/**
 * Starts the response now and ends it with the reply later. Blank space, which JSON allows, keeps
 * an idle timeout of the runtime from cutting a long start.
 */
function replying(response: ServerResponse, head: object): Reply {
  response.writeHead(200, {
    'content-type': 'application/json',
    connection: 'close',
  });
  response.flushHeaders();
  const beat = setInterval(() => response.write(' '), 3000);
  response.once('close', () => clearInterval(beat));
  return (result) => {
    clearInterval(beat);
    if (!response.writableEnded) response.end(JSON.stringify({ ...head, ...result }));
  };
}

const failure = (error: unknown) => ({
  error: {
    code: TinfraError.is(error) ? error.code : 'resource_failed',
    message: error instanceof Error ? error.message : 'The host failed without an error',
  },
});

function watch(run: Run, response: ServerResponse, reply: Reply): void {
  run.watching.add(reply);
  const stop = run.source.onDeath((cause) => reply(failure(cause)));
  response.once('close', () => {
    run.watching.delete(reply);
    stop();
  });
}

interface Asked {
  readonly run: string;
  readonly request: string;
  /** Absent in a watch, which asks for nothing. */
  readonly names?: readonly string[];
}

function read(run: Run, route: string, body: string): Asked | undefined {
  const asked: Option.Option<Asked> = route === routes.watch ? readWatch(body) : readRequest(body);
  const value = Option.getOrUndefined(asked);
  return value?.run === run.id ? value : undefined;
}

const maxReports = 100;

/** Keeps a valid report; anything else is refused and changes nothing. */
function receive(run: Run, body: string, response: ServerResponse): void {
  const told = Option.getOrUndefined(readReport(body));
  if (told?.run !== run.id) return refuse(response, 400);
  const { event } = told;
  if (event.kind === 'failed') {
    if (run.failures.length < maxReports) run.failures.push(event.diagnostic);
  } else if (event.kind === 'open') run.open.add(event.owner);
  else run.open.delete(event.owner);
  return refuse(response, 204);
}

async function answer(run: Run, incoming: IncomingMessage, response: ServerResponse) {
  const route = incoming.url ?? '';
  const known = Object.values(routes).includes(route);
  if (incoming.method !== 'POST' || !known) return refuse(response, 404);
  // Before the body is read: a caller without the token gets nothing parsed.
  if (!authorized(run, incoming.headers.authorization)) return refuse(response, 401);
  const body = await bodyOf(incoming);
  if (body === undefined) return refuse(response, 413);
  if (route === routes.report) return receive(run, body, response);
  const asked = read(run, route, body);
  if (!asked) return refuse(response, 400);
  if (run.expired) return refuse(response, 401);
  const reply = replying(response, {
    version,
    run: run.id,
    request: asked.request,
  });
  if (!asked.names) return watch(run, response, reply);
  return run.source.acquire(asked.names).then(
    (outputs) => reply({ outputs }),
    (error: unknown) => reply(failure(error)),
  );
}

const listen = (server: Server) =>
  Effect.callback<number, Error>((resume) => {
    server.once('error', (error) => resume(Effect.fail(error)));
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') resume(Effect.succeed(address.port));
    });
  });

const shut = (server: Server) =>
  Effect.callback<void>((resume) => {
    server.close(() => resume(Effect.void));
    server.closeAllConnections();
  });

/** Expires the token, tells the workers that still wait, closes the source and then the server. */
function end(run: Run, server: Server, options: CloseOptions | undefined) {
  run.expired = true;
  for (const reply of run.watching)
    reply(failure(new TinfraError('missing_resource', 'The run of this host has ended')));
  return Effect.runPromise(
    Effect.tryPromise({
      try: () => run.source.close(options),
      catch: (error) => error,
    }).pipe(Effect.ensuring(shut(server))),
  );
}

/** Serves `source` to the workers of one run, on loopback only; `signal` ends the run as failed. */
export async function serveRun(
  source: Source,
  { signal }: { readonly signal?: AbortSignal | undefined } = {},
): Promise<Served> {
  signal?.throwIfAborted();
  const token = randomBytes(32).toString('base64url');
  const run: Run = {
    id: randomUUID(),
    authorization: Buffer.from(`Bearer ${token}`),
    source,
    watching: new Set(),
    failures: [],
    open: new Set(),
    expired: false,
  };
  const server = createServer((incoming, response) => {
    // A request cut while it is read has nobody to answer.
    void answer(run, incoming, response).catch(() => response.destroy());
  });
  const port = await Effect.runPromise(listen(server));
  let closed: Promise<void> | undefined;
  const abort = () => void close({ failed: true }).catch(() => {});
  const close = (options?: CloseOptions) => {
    signal?.removeEventListener('abort', abort);
    return (closed ??= end(run, server, options));
  };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const connection = JSON.stringify({ version, port, run: run.id, token });
  const reports = () => ({
    failures: [...run.failures],
    unclosed: run.open.size > 0,
  });
  return { connection, reports, close, [Symbol.asyncDispose]: () => close() };
}

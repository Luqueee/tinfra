import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { Effect, Option } from 'effect';
import { TinfraError } from '../../../errors';
import type { CloseOptions, SessionOutputs } from '../../../environment/types';
import { maxBodyBytes, readRequest, route, version } from './protocol';

/** What a host serves. `close` releases it and rejects what is still being acquired. */
export interface Source {
  acquire(names: readonly string[]): Promise<SessionOutputs>;
  close(options?: CloseOptions): Promise<void>;
}

export interface Served extends AsyncDisposable {
  /** All a worker needs, and a secret: never log it or put it in the environment of an application. */
  readonly connection: string;
  /** Ends the run: the token expires at once, then the source closes. Same result when repeated. */
  close(options?: CloseOptions): Promise<void>;
}

interface Run {
  readonly id: string;
  readonly authorization: Buffer;
  readonly source: Source;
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

function send(response: ServerResponse, status: number, body?: object): void {
  response.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
  response.end(body ? JSON.stringify(body) : undefined);
}

async function answer(run: Run, incoming: IncomingMessage, response: ServerResponse) {
  if (incoming.method !== 'POST' || incoming.url !== route) return send(response, 404);
  // Before the body is read: a caller without the token gets nothing parsed.
  if (!authorized(run, incoming.headers.authorization)) return send(response, 401);
  const body = await bodyOf(incoming);
  if (body === undefined) return send(response, 413);
  const asked = Option.getOrUndefined(readRequest(body));
  if (!asked || asked.run !== run.id) return send(response, 400);
  if (run.expired) return send(response, 401);
  const head = { version, run: run.id, request: asked.request };
  const reply = await run.source.acquire(asked.names).then(
    (outputs) => ({ ...head, outputs }),
    (error: unknown) => ({
      ...head,
      error: {
        code: TinfraError.is(error) ? error.code : 'resource_failed',
        message: error instanceof Error ? error.message : 'The host failed without an error',
      },
    }),
  );
  return send(response, 200, reply);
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
    run.expired = true;
    signal?.removeEventListener('abort', abort);
    return (closed ??= Effect.runPromise(
      Effect.tryPromise({ try: () => source.close(options), catch: (error) => error }).pipe(
        Effect.ensuring(shut(server)),
      ),
    ));
  };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const connection = JSON.stringify({ version, port, run: run.id, token });
  return { connection, close, [Symbol.asyncDispose]: () => close() };
}

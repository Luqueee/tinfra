import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { Effect } from 'effect';
import type { NetworkService } from '../model';
import type { Message } from '../wire';
import { endToEnd, hasBody } from './service';
import type { Service, Tap } from './service';

/** A function that plays the part of a service. */
type Handler = Extract<NetworkService, (request: Request) => unknown>;

interface Call {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array> | null;
  readonly signal: AbortSignal;
}

async function ask(service: Handler, { method, url, headers, body, signal }: Call) {
  const init: RequestInit & { duplex: 'half' } = {
    method,
    headers: Object.entries(headers).flatMap(([name, value]) =>
      [value ?? []].flat().map((one): [string, string] => [name, one]),
    ),
    body,
    signal,
    duplex: 'half',
  };
  const response = await service(new Request(url, init));
  const cookies = response.headers.getSetCookie();
  const replied = endToEnd({
    ...Object.fromEntries(response.headers),
    ...(cookies.length > 0 && { 'set-cookie': cookies }),
  });
  return { response, status: response.status, headers: replied };
}

/** The upload as a web stream that reads only when asked, and never closes the connection. */
function uploadOf(source: Readable, incoming: IncomingMessage, abandoned: () => void) {
  let control: ReadableStreamDefaultController<Uint8Array> | undefined;
  const take = (chunk: Uint8Array) => {
    source.pause();
    control?.enqueue(chunk);
  };
  const end = () => control?.close();
  const lost = () => control?.error(new Error('The caller abandoned the upload'));
  /** The function asked for the body, so the rest of it is still owed to it. */
  let reading = false;
  /** Whatever was not read is thrown away, so that the connection can go on. */
  const discard = () => {
    source.off('data', take).off('end', end).resume();
  };
  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        control = controller;
        source.on('data', take).once('end', end).once('aborted', lost).once('error', lost);
        source.pause();
      },
      pull: () => {
        reading = true;
        source.resume();
      },
      cancel: discard,
    },
    // Nothing is asked of the caller until the function asks.
    { highWaterMark: 0 },
  );
  /** As a Node server does: an upload nobody reads is thrown away with the reply. */
  const done = () => {
    if (reading) return watch();
    control?.error(new Error('The reply to this call has already ended'));
    discard();
  };
  /** After the reply, only the connection still tells that the caller left. */
  const watch = () => {
    if (incoming.complete) return;
    const { socket } = incoming;
    socket.once('close', lost).once('close', abandoned);
    source.once('end', () => socket.off('close', lost).off('close', abandoned));
  };
  return { stream, done };
}

/** The body of the `Request`, and what to do with the upload once the reply is over. */
async function bodyOf(incoming: IncomingMessage, source: Readable, abandoned: () => void) {
  const none = { body: null, done: () => {} };
  if (!hasBody(incoming)) return none;
  if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
    const { stream, done } = uploadOf(source, incoming, abandoned);
    return { body: stream, done };
  }
  // A `Request` of a read takes no body, also when the caller framed an empty one.
  const bytes = await buffer(source);
  return bytes.length > 0 ? { ...none, body: new Uint8Array(bytes) } : none;
}

/** The reply as a Node stream. Destroying it tells the service that nobody is listening. */
function replyOf(body: ReadableStream<Uint8Array>): Readable {
  const reader = body.getReader();
  return new Readable({
    read() {
      reader.read().then(
        ({ value }) => this.push(value ?? null),
        (error: Error) => this.destroy(error),
      );
    },
    destroy(error, callback) {
      reader.cancel(error).then(
        () => callback(error),
        () => callback(error),
      );
    },
  });
}

async function give(
  reply: {
    readonly status: number;
    readonly headers: IncomingHttpHeaders;
    readonly body: ReadableStream<Uint8Array> | null;
  },
  outgoing: ServerResponse,
) {
  outgoing.writeHead(reply.status, reply.headers);
  outgoing.flushHeaders();
  // Ending either side ends the other: the service learns that the caller left.
  if (reply.body) await pipeline(replyOf(reply.body), outgoing);
  else outgoing.end();
}

/** Cuts the caller and takes the rest of a reply that nobody will get. */
async function drop({ body }: Response, incoming: IncomingMessage, signal: AbortSignal) {
  incoming.socket.destroy();
  await body?.pipeTo(new WritableStream(), { signal });
}

const streamed = async (
  service: Handler,
  url: string,
  [incoming, outgoing]: readonly [IncomingMessage, ServerResponse],
  { signal, body = incoming, lose }: Tap & { readonly signal: AbortSignal },
) => {
  const left = new AbortController();
  const leave = () => left.abort(new Error('The caller left'));
  let lost = false;
  outgoing.once('close', () => {
    if (!outgoing.writableFinished && !lost) leave();
  });
  if (incoming.headers.expect !== undefined) outgoing.writeContinue();
  const upload = await bodyOf(incoming, body, leave);
  const { response, status, headers } = await ask(service, {
    method: incoming.method ?? 'GET',
    url,
    headers: endToEnd(incoming.headers),
    body: upload.body,
    signal: AbortSignal.any([signal, left.signal]),
  });
  const finished = await lose?.(status);
  if (finished) {
    lost = true;
    await drop(response, incoming, signal);
    return finished();
  }
  await give({ status, headers, body: response.body }, outgoing);
  upload.done();
};

const whole = async (
  service: Handler,
  url: string,
  { method, headers, body }: Message,
  signal: AbortSignal,
) => {
  const bytes = body.length > 0 ? new Uint8Array(body) : null;
  const call = { method, url, headers, body: bytes, signal };
  const { response, ...reply } = await ask(service, call);
  return { ...reply, body: new Uint8Array(await response.arrayBuffer()) };
};

/** A service that is a function. `address` is where the proxy listens for it. */
export const played = (service: Handler, address: () => string): Service => ({
  forward: (message) =>
    Effect.tryPromise({
      try: (signal) => whole(service, address() + message.path, message, signal),
      catch: (error) => error,
    }),
  stream: (incoming, outgoing, tap) =>
    Effect.tryPromise({
      try: (signal) => {
        const url = address() + (incoming.url ?? '/');
        return streamed(service, url, [incoming, outgoing], { ...tap, signal });
      },
      catch: (error) => error,
    }),
});

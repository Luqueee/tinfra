import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Effect } from 'effect';
import type { NetworkService } from '../model';
import type { Message } from '../wire';
import { endToEnd, hasBody } from './service';
import type { Service } from './service';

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
function uploadOf(incoming: IncomingMessage) {
  let control: ReadableStreamDefaultController<Uint8Array> | undefined;
  const take = (chunk: Uint8Array) => {
    incoming.pause();
    control?.enqueue(chunk);
  };
  const end = () => control?.close();
  const lost = () => control?.error(new Error('The caller abandoned the upload'));
  /** Whatever was not read is thrown away, so that the connection can go on. */
  const discard = () => {
    incoming.off('data', take).off('end', end).resume();
  };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      control = controller;
      incoming.on('data', take).once('end', end).once('aborted', lost).once('error', lost);
      incoming.pause();
    },
    pull: () => void incoming.resume(),
    cancel: discard,
  });
  const done = () => {
    control?.error(new Error('The reply to this call has already ended'));
    discard();
  };
  return { stream, done };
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

const streamed = async (
  service: Handler,
  url: string,
  [incoming, outgoing]: readonly [IncomingMessage, ServerResponse],
  signal: AbortSignal,
) => {
  const left = new AbortController();
  outgoing.once('close', () => {
    if (!outgoing.writableFinished) left.abort(new Error('The caller left'));
  });
  if (incoming.headers.expect !== undefined) outgoing.writeContinue();
  const upload = hasBody(incoming) ? uploadOf(incoming) : undefined;
  const { response, status, headers } = await ask(service, {
    method: incoming.method ?? 'GET',
    url,
    headers: endToEnd(incoming.headers),
    body: upload?.stream ?? null,
    signal: AbortSignal.any([signal, left.signal]),
  });
  outgoing.writeHead(status, headers);
  outgoing.flushHeaders();
  // Ending either side ends the other: the service learns that the caller left.
  if (response.body) await pipeline(replyOf(response.body), outgoing);
  else outgoing.end();
  upload?.done();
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
  stream: (incoming, outgoing) =>
    Effect.tryPromise({
      try: (signal) =>
        streamed(service, address() + (incoming.url ?? '/'), [incoming, outgoing], signal),
      catch: (error) => error,
    }),
});

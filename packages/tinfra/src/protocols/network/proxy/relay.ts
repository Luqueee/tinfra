import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http';
import { Effect } from 'effect';
import { endToEnd } from './service';
import type { Tap } from './service';
import type { Readable } from 'node:stream';

/** Gives the reply to the caller as it arrives. A reply cut short cuts the caller too. */
function answer(response: IncomingMessage, outgoing: ServerResponse): void {
  response.on('error', () => outgoing.destroy());
  response.once('close', () => {
    if (!response.complete) outgoing.destroy();
  });
  try {
    outgoing.writeHead(response.statusCode ?? 502, endToEnd(response.headers));
  } catch {
    outgoing.destroy();
    return;
  }
  // An event stream may send nothing for a long time after its headers.
  outgoing.flushHeaders();
  response.pipe(outgoing, { end: false });
  response.once('end', () => {
    outgoing.addTrailers(response.trailers);
    outgoing.end();
  });
}

/** Cuts the caller and takes the rest of the reply, to learn that the service finished it. */
function swallow(response: IncomingMessage, outgoing: ServerResponse, finished: () => void) {
  response.once('end', () => {
    if (response.complete) finished();
  });
  response.resume();
  outgoing.req.socket.destroy();
}

/** What the caller gets once the service answers: the reply, or nothing when a fault loses it. */
function respond(
  response: IncomingMessage,
  outgoing: ServerResponse,
  lose: Tap['lose'],
  cut: () => void,
) {
  if (!lose) return answer(response, outgoing);
  response.on('error', () => outgoing.destroy());
  void lose(response.statusCode ?? 502).then((finished) => {
    if (!finished) return answer(response, outgoing);
    cut();
    swallow(response, outgoing, finished);
  });
}

function connect(open: () => ClientRequest, outgoing: ServerResponse): ClientRequest {
  const upstream = open();
  const { socket } = outgoing.req;
  upstream.on('continue', () => outgoing.writeContinue());
  // No reply means the service is down: the caller gets none either.
  upstream.on('error', () => {
    if (!outgoing.headersSent) socket.destroy();
  });
  return upstream;
}

/**
 * Sends the upload on as it arrives, at the pace of the service; returns how to stop. Not `pipe`:
 * Node no longer emits `drain` on a request once its reply has ended.
 */
function upload(incoming: IncomingMessage, body: Readable, upstream: ClientRequest): () => void {
  const send = (chunk: Buffer) => {
    body.pause();
    upstream.write(chunk, () => body.resume());
  };
  body.on('data', send);
  body.once('end', () => {
    if (upstream.destroyed) return;
    upstream.addTrailers(incoming.trailers);
    upstream.end();
  });
  return () => {
    body.off('data', send).resume();
  };
}

/**
 * One call in both directions. It is over when the caller has its reply or left, the connection to
 * the service is closed and nothing more of the upload can arrive; interrupting it cuts both.
 */
export const relay = (
  open: () => ClientRequest,
  [incoming, outgoing]: readonly [IncomingMessage, ServerResponse],
  { body = incoming, lose }: Tap = {},
) =>
  Effect.callback<void>((resume) => {
    const upstream = connect(open, outgoing);
    let stop: (() => void) | undefined;
    const { socket } = incoming;
    let replied = false;
    let closed = false;
    // A lost reply cuts the caller, and the service still has to finish.
    let lost = false;
    const settle = () => {
      if (!replied || !closed || !(incoming.complete || socket.destroyed)) return;
      socket.off('close', left);
      incoming.off('end', settle);
      resume(Effect.void);
    };
    // Only an upload still open: a reply may be complete while it goes on.
    const left = () => {
      if (!incoming.complete && !lost) upstream.destroy();
      settle();
    };
    upstream.once('response', (response) => respond(response, outgoing, lose, () => (lost = true)));
    upstream.once('close', () => {
      closed = true;
      // The service wants no more: take the rest, so that the caller can finish and read.
      stop?.();
      settle();
    });
    outgoing.once('close', () => {
      replied = true;
      if (!outgoing.writableFinished && !lost) upstream.destroy();
      settle();
    });
    socket.once('close', left);
    stop = upload(incoming, body, upstream);
    incoming.on('end', settle);
    return Effect.sync(() => {
      socket.off('close', left);
      upstream.destroy();
    });
  });

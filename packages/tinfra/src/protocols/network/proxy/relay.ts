import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http';
import { Effect } from 'effect';
import { endToEnd } from './service';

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

/** Sends the upload on as it arrives, at the pace of the service. */
function upload(incoming: IncomingMessage, upstream: ClientRequest): void {
  incoming.pipe(upstream, { end: false });
  incoming.once('end', () => {
    if (upstream.destroyed) return;
    upstream.addTrailers(incoming.trailers);
    upstream.end();
  });
}

/**
 * One call in both directions. It is over when the caller has its reply or left, the connection to
 * the service is closed and nothing more of the upload can arrive; interrupting it cuts both.
 */
export const relay = (
  open: () => ClientRequest,
  incoming: IncomingMessage,
  outgoing: ServerResponse,
) =>
  Effect.callback<void>((resume) => {
    const upstream = open();
    const { socket } = incoming;
    let replied = false;
    let closed = false;
    const settle = () => {
      if (!replied || !closed || !(incoming.complete || socket.destroyed)) return;
      socket.off('close', left);
      incoming.off('end', settle);
      resume(Effect.void);
    };
    // Only an upload still open: a reply may be complete while it goes on.
    const left = () => {
      if (!incoming.complete) upstream.destroy();
      settle();
    };
    upstream.on('continue', () => outgoing.writeContinue());
    // No reply means the service is down: the caller gets none either.
    upstream.on('error', () => {
      if (!outgoing.headersSent) socket.destroy();
    });
    upstream.once('response', (response) => answer(response, outgoing));
    upstream.once('close', () => {
      closed = true;
      // The service wants no more: take the rest, so that the caller can finish and read.
      incoming.unpipe(upstream);
      incoming.resume();
      settle();
    });
    outgoing.once('close', () => {
      replied = true;
      if (!outgoing.writableFinished) upstream.destroy();
      settle();
    });
    socket.once('close', left);
    upload(incoming, upstream);
    incoming.on('end', settle);
    return Effect.sync(() => {
      socket.off('close', left);
      upstream.destroy();
    });
  });

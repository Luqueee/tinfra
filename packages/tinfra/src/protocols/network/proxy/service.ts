import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import type { Readable } from 'node:stream';
import type { Effect } from 'effect';
import type { Message, Reply } from '../wire';

/** What a fault changes in a streamed call. */
export interface Tap {
  /** Where the upload is read from, when something reads the request first. */
  readonly body?: Readable;
  /**
   * Asked when the service answers. With a function back, the caller gets no reply, and the
   * function is called when the service has finished it.
   */
  readonly lose?: (status: number) => Promise<(() => void) | undefined>;
}

/** How the proxy reaches a service: whole messages while faults are armed, streams otherwise. */
export interface Service {
  readonly forward: (message: Message) => Effect.Effect<Reply, unknown>;
  /** Carries one call in both directions as the bytes arrive, until both sides are done with it. */
  readonly stream: (
    incoming: IncomingMessage,
    outgoing: ServerResponse,
    tap?: Tap,
  ) => Effect.Effect<void, unknown>;
}

/** Headers that belong to one connection, not to the message. */
const HOP_BY_HOP = [
  'host',
  'expect',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

export function endToEnd(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const listed = (headers.connection ?? '').split(',').map((name) => name.trim().toLowerCase());
  const drop = new Set([...HOP_BY_HOP, ...listed]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !drop.has(name)));
}

export const hasBody = ({ headers }: IncomingMessage) =>
  headers['transfer-encoding'] !== undefined || Number(headers['content-length']) > 0;
